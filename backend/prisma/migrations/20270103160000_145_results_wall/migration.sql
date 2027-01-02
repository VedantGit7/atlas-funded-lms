-- 145: results wall (competitor plan #17, 3 Jan 2027).
--
-- A learner shares a result (passed a challenge, got funded, first payout, a
-- milestone) with a short story and a proof screenshot. Staff check the proof
-- and approve or decline; an approved result shows on the academy's public
-- results page, under the name the learner chose: full name, first name,
-- initials, or none. The proof stays private (it often shows account
-- details) and is never on the public page.
--
-- Results are personal data: app.erase_member() deletes a member's, and
-- their proof files (backend/prisma/sql/functions/132_member_erasure.sql).

BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE public.results_wall_entries (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  membership_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('challenge_passed', 'funded', 'payout', 'milestone', 'other')),
  headline text NOT NULL CHECK (length(btrim(headline)) BETWEEN 3 AND 120),
  story text CHECK (story IS NULL OR length(story) <= 1000),
  achieved_on date,
  proof_asset_reference_id uuid,
  name_display text NOT NULL DEFAULT 'first_name'
    CHECK (name_display IN ('full', 'first_name', 'initials', 'anonymous')),
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'DECLINED', 'WITHDRAWN')),
  review_note text CHECK (review_note IS NULL OR length(review_note) <= 1000),
  reviewed_by_membership_id uuid,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT results_wall_entries_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT results_wall_entries_membership_fkey FOREIGN KEY (tenant_id, membership_id)
    REFERENCES public.memberships (tenant_id, id) ON DELETE CASCADE
);

CREATE INDEX results_wall_entries_status_idx
  ON public.results_wall_entries (tenant_id, status, reviewed_at DESC, created_at DESC);
CREATE INDEX results_wall_entries_member_idx
  ON public.results_wall_entries (tenant_id, membership_id, created_at DESC);

ALTER TABLE public.results_wall_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.results_wall_entries FORCE ROW LEVEL SECURITY;
CREATE POLICY results_wall_entries_tenant_isolation ON public.results_wall_entries
  FOR ALL TO atlas_app, atlas_worker
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());
-- The platform role erases a member's rows (app.erase_member()).
CREATE POLICY results_wall_entries_platform_scope ON public.results_wall_entries
  FOR ALL TO atlas_platform USING (true) WITH CHECK (true);

COMMENT ON TABLE public.results_wall_entries IS
  'A learner''s result for the public results wall, with private proof, reviewed by staff before it shows.';
COMMENT ON COLUMN public.results_wall_entries.name_display IS
  'How the learner''s name shows on the public wall: full, first_name, initials or anonymous.';

COMMIT;
