-- 147: saved glossary terms (competitor plan #9, 3 Jan 2027).
--
-- A learner saves a glossary term, as they save a lesson (143), and finds it
-- on the same "Saved" page.
--
-- Saved terms are personal data: app.erase_member() deletes a member's
-- (backend/prisma/sql/functions/132_member_erasure.sql).

BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE public.glossary_bookmarks (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  membership_id uuid NOT NULL,
  term_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT glossary_bookmarks_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT glossary_bookmarks_member_term_key UNIQUE (tenant_id, membership_id, term_id),
  CONSTRAINT glossary_bookmarks_membership_fkey FOREIGN KEY (tenant_id, membership_id)
    REFERENCES public.memberships (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT glossary_bookmarks_term_fkey FOREIGN KEY (tenant_id, term_id)
    REFERENCES public.glossary_terms (tenant_id, id) ON DELETE CASCADE
);

CREATE INDEX glossary_bookmarks_member_idx
  ON public.glossary_bookmarks (tenant_id, membership_id, created_at DESC);

ALTER TABLE public.glossary_bookmarks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.glossary_bookmarks FORCE ROW LEVEL SECURITY;
CREATE POLICY glossary_bookmarks_tenant_isolation ON public.glossary_bookmarks
  FOR ALL TO atlas_app, atlas_worker
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());
-- The platform role erases a member's rows (app.erase_member()).
CREATE POLICY glossary_bookmarks_platform_scope ON public.glossary_bookmarks
  FOR ALL TO atlas_platform USING (true) WITH CHECK (true);

COMMENT ON TABLE public.glossary_bookmarks IS
  'A glossary term a learner saved to come back to.';

COMMIT;
