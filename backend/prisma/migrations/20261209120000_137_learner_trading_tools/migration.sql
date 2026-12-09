-- The free trading tools (QA review 1 decision D4, remediation step S1.10).
--
-- The homepage offered a trade journal and a habit tracker that did not
-- exist. Learners now keep both in their free account: each row belongs to
-- one member of one academy, and only that member reads or changes it (the
-- service checks the member; row level security keeps academies apart). The
-- risk calculator keeps nothing, so it has no table.
--
-- trade_journal_entries: one trade the learner wrote down: the day, the
-- market, long or short, prices and size, the profit or loss in their own
-- account's money, the setup, notes, and whether they followed their plan.
--
-- learner_habits: a habit the learner tracks, with the days they ticked it.
-- The days are kept on the habit (at most about a year of them), so a habit
-- and its history are one row.
--
-- Both are personal data: app.erase_member() deletes them (backend/prisma/sql).

BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE public.trade_journal_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  membership_id uuid NOT NULL,
  traded_on date NOT NULL,
  instrument text NOT NULL CHECK (length(instrument) BETWEEN 1 AND 40),
  direction text NOT NULL CHECK (direction IN ('long', 'short')),
  entry_price numeric(20, 8) CHECK (entry_price IS NULL OR entry_price > 0),
  exit_price numeric(20, 8) CHECK (exit_price IS NULL OR exit_price > 0),
  quantity numeric(20, 8) CHECK (quantity IS NULL OR quantity > 0),
  profit_loss numeric(16, 2),
  setup text CHECK (setup IS NULL OR length(setup) BETWEEN 1 AND 120),
  notes text CHECK (notes IS NULL OR length(notes) BETWEEN 1 AND 4000),
  followed_plan boolean,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT trade_journal_entries_membership_id_tenant_fkey
    FOREIGN KEY (tenant_id, membership_id) REFERENCES public.memberships(tenant_id, id)
    ON DELETE CASCADE
);

CREATE INDEX trade_journal_entries_member_idx
  ON public.trade_journal_entries (tenant_id, membership_id, traded_on DESC, created_at DESC);

ALTER TABLE public.trade_journal_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trade_journal_entries FORCE ROW LEVEL SECURITY;

CREATE POLICY trade_journal_entries_tenant_isolation ON public.trade_journal_entries
  FOR ALL TO atlas_app, atlas_worker
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());
-- The platform role erases a member's rows (app.erase_member()).
CREATE POLICY trade_journal_entries_platform_scope ON public.trade_journal_entries
  FOR ALL TO atlas_platform USING (true) WITH CHECK (true);

COMMENT ON TABLE public.trade_journal_entries IS
  'A trade a learner wrote in their trade journal (free tools): day, market, direction, prices, size, profit or loss, setup, notes, plan followed.';

CREATE TABLE public.learner_habits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  membership_id uuid NOT NULL,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  position integer NOT NULL DEFAULT 0 CHECK (position BETWEEN 0 AND 1000),
  checked_on date[] NOT NULL DEFAULT '{}',
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT learner_habits_membership_id_tenant_fkey
    FOREIGN KEY (tenant_id, membership_id) REFERENCES public.memberships(tenant_id, id)
    ON DELETE CASCADE,
  CONSTRAINT learner_habits_checked_on_check CHECK (cardinality(checked_on) <= 400)
);

CREATE INDEX learner_habits_member_idx
  ON public.learner_habits (tenant_id, membership_id, position, created_at);

ALTER TABLE public.learner_habits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.learner_habits FORCE ROW LEVEL SECURITY;

CREATE POLICY learner_habits_tenant_isolation ON public.learner_habits
  FOR ALL TO atlas_app, atlas_worker
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());
-- The platform role erases a member's rows (app.erase_member()).
CREATE POLICY learner_habits_platform_scope ON public.learner_habits
  FOR ALL TO atlas_platform USING (true) WITH CHECK (true);

COMMENT ON TABLE public.learner_habits IS
  'A habit a learner tracks in the habit tracker (free tools), with the days they ticked it.';

COMMIT;
