-- 142: batch seats, waitlist and entry by application (competitor plan #18
-- and #19, 3 Jan 2027).
--
-- batches.seat_limit: how many learners a batch takes; empty means no limit.
--
-- batch_seat_requests: a learner asking for a seat, from the course page or
-- an application form linked to the batch. Staff approve (the learner joins
-- the batch and its course) or decline, and the learner is told either way.
-- While the batch is full, requests wait: that is the waitlist.
--
-- marketing_forms.batch_id: an application form whose entries become seat
-- requests for that batch.
--
-- Seat requests are personal data: app.erase_member() deletes a member's
-- (backend/prisma/sql/functions/132_member_erasure.sql).

BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.batches
  ADD COLUMN seat_limit integer CHECK (seat_limit IS NULL OR seat_limit BETWEEN 1 AND 100000);

CREATE TABLE public.batch_seat_requests (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  batch_id uuid NOT NULL,
  membership_id uuid,
  contact_email text CHECK (contact_email IS NULL OR length(contact_email) <= 320),
  contact_name text CHECK (contact_name IS NULL OR length(contact_name) <= 200),
  source text NOT NULL DEFAULT 'learner' CHECK (source IN ('learner', 'application', 'staff')),
  marketing_submission_id uuid,
  message text CHECK (message IS NULL OR length(message) <= 1000),
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'DECLINED', 'WITHDRAWN')),
  decision_note text CHECK (decision_note IS NULL OR length(decision_note) <= 1000),
  decided_by_membership_id uuid,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT batch_seat_requests_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT batch_seat_requests_batch_fkey FOREIGN KEY (tenant_id, batch_id)
    REFERENCES public.batches (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT batch_seat_requests_membership_fkey FOREIGN KEY (tenant_id, membership_id)
    REFERENCES public.memberships (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT batch_seat_requests_who CHECK (membership_id IS NOT NULL OR contact_email IS NOT NULL)
);

-- One open request per learner (or per email, for an application) per batch.
CREATE UNIQUE INDEX batch_seat_requests_open_member_key
  ON public.batch_seat_requests (tenant_id, batch_id, membership_id)
  WHERE status = 'PENDING' AND membership_id IS NOT NULL;
CREATE UNIQUE INDEX batch_seat_requests_open_email_key
  ON public.batch_seat_requests (tenant_id, batch_id, lower(contact_email))
  WHERE status = 'PENDING' AND membership_id IS NULL;
CREATE INDEX batch_seat_requests_batch_idx
  ON public.batch_seat_requests (tenant_id, batch_id, status, created_at);
CREATE INDEX batch_seat_requests_member_idx
  ON public.batch_seat_requests (tenant_id, membership_id, created_at DESC);

ALTER TABLE public.batch_seat_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.batch_seat_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY batch_seat_requests_tenant_isolation ON public.batch_seat_requests
  FOR ALL TO atlas_app, atlas_worker
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());
-- The platform role erases a member's rows (app.erase_member()).
CREATE POLICY batch_seat_requests_platform_scope ON public.batch_seat_requests
  FOR ALL TO atlas_platform USING (true) WITH CHECK (true);

ALTER TABLE public.marketing_forms ADD COLUMN batch_id uuid;
ALTER TABLE public.marketing_forms
  ADD CONSTRAINT marketing_forms_batch_fkey FOREIGN KEY (tenant_id, batch_id)
  REFERENCES public.batches (tenant_id, id) ON DELETE SET NULL (batch_id);

COMMENT ON COLUMN public.batches.seat_limit IS
  'How many learners the batch takes; NULL means no limit. Requests past it wait on the waitlist.';
COMMENT ON TABLE public.batch_seat_requests IS
  'A request for a seat in a batch, from a learner or an application form, that staff approve or decline.';
COMMENT ON COLUMN public.marketing_forms.batch_id IS
  'An application form: each entry becomes a seat request for this batch.';

COMMIT;
