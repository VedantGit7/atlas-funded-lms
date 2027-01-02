-- 144: class scorecards (competitor plan #20, 3 Jan 2027).
--
-- Staff mark each learner in a batch out of 10 on the batch's criteria (the
-- criteria and pass mark live in batches.metadata_json.scorecard). When a
-- learner's average first reaches the pass mark, batch_memberships
-- .scorecard_passed_at is set and a batch.scorecard_passed event goes out, so
-- an automation rule can send an offer or a reward code (plan #21).
--
-- Scores are personal data: app.erase_member() deletes a member's
-- (backend/prisma/sql/functions/132_member_erasure.sql).

BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.batch_memberships ADD COLUMN scorecard_passed_at timestamptz;

CREATE TABLE public.batch_scorecard_scores (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  batch_id uuid NOT NULL,
  membership_id uuid NOT NULL,
  criterion_key text NOT NULL CHECK (criterion_key ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(criterion_key) <= 40),
  score numeric(3,1) NOT NULL CHECK (score >= 0 AND score <= 10),
  note text CHECK (note IS NULL OR length(note) <= 500),
  scored_by_membership_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT batch_scorecard_scores_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT batch_scorecard_scores_one_key UNIQUE (tenant_id, batch_id, membership_id, criterion_key),
  CONSTRAINT batch_scorecard_scores_batch_fkey FOREIGN KEY (tenant_id, batch_id)
    REFERENCES public.batches (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT batch_scorecard_scores_membership_fkey FOREIGN KEY (tenant_id, membership_id)
    REFERENCES public.memberships (tenant_id, id) ON DELETE CASCADE
);

CREATE INDEX batch_scorecard_scores_member_idx
  ON public.batch_scorecard_scores (tenant_id, membership_id);

ALTER TABLE public.batch_scorecard_scores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.batch_scorecard_scores FORCE ROW LEVEL SECURITY;
CREATE POLICY batch_scorecard_scores_tenant_isolation ON public.batch_scorecard_scores
  FOR ALL TO atlas_app, atlas_worker
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());
-- The platform role erases a member's rows (app.erase_member()).
CREATE POLICY batch_scorecard_scores_platform_scope ON public.batch_scorecard_scores
  FOR ALL TO atlas_platform USING (true) WITH CHECK (true);

COMMENT ON TABLE public.batch_scorecard_scores IS
  'A learner''s mark out of 10 on one criterion of their batch''s scorecard.';
COMMENT ON COLUMN public.batch_memberships.scorecard_passed_at IS
  'When the learner''s scorecard average first reached the batch''s pass mark.';

COMMIT;
