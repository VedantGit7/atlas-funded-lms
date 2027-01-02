-- 143: lesson bookmarks (competitor plan #9, 3 Jan 2027).
--
-- A learner saves a lesson to come back to, with an optional note, and finds
-- every saved lesson on one "Saved" page.
--
-- Bookmarks are personal data: app.erase_member() deletes a member's
-- (backend/prisma/sql/functions/132_member_erasure.sql).

BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE public.lesson_bookmarks (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  membership_id uuid NOT NULL,
  lesson_id uuid NOT NULL,
  note text CHECK (note IS NULL OR length(note) <= 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT lesson_bookmarks_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT lesson_bookmarks_member_lesson_key UNIQUE (tenant_id, membership_id, lesson_id),
  CONSTRAINT lesson_bookmarks_membership_fkey FOREIGN KEY (tenant_id, membership_id)
    REFERENCES public.memberships (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT lesson_bookmarks_lesson_fkey FOREIGN KEY (tenant_id, lesson_id)
    REFERENCES public.lessons (tenant_id, id) ON DELETE CASCADE
);

CREATE INDEX lesson_bookmarks_member_idx
  ON public.lesson_bookmarks (tenant_id, membership_id, created_at DESC);

ALTER TABLE public.lesson_bookmarks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lesson_bookmarks FORCE ROW LEVEL SECURITY;
CREATE POLICY lesson_bookmarks_tenant_isolation ON public.lesson_bookmarks
  FOR ALL TO atlas_app, atlas_worker
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());
-- The platform role erases a member's rows (app.erase_member()).
CREATE POLICY lesson_bookmarks_platform_scope ON public.lesson_bookmarks
  FOR ALL TO atlas_platform USING (true) WITH CHECK (true);

COMMENT ON TABLE public.lesson_bookmarks IS
  'A lesson a learner saved to come back to, with an optional note.';

COMMIT;
