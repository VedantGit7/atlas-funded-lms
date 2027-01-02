-- 146: trading drills on lessons (competitor plan #13, 3 Jan 2027).
--
-- A drill is a trading task on a lesson ("open a buy with a stop loss no more
-- than $5 away, risking at most 1%"), done in a short simulated gold market
-- built by the trading competition's engine. Each order is checked against
-- the drill's rules on the server and the attempt is marked passed or not.
-- The market only moves while the learner has the drill open, so an attempt
-- can be left and picked up again.
--
-- Attempts are personal data: app.erase_member() deletes a member's
-- (backend/prisma/sql/functions/132_member_erasure.sql).

BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE public.lesson_drills (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  lesson_id uuid NOT NULL,
  is_enabled boolean NOT NULL DEFAULT true,
  settings_json jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT lesson_drills_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT lesson_drills_lesson_key UNIQUE (tenant_id, lesson_id),
  CONSTRAINT lesson_drills_settings_object CHECK (jsonb_typeof(settings_json) = 'object'),
  CONSTRAINT lesson_drills_lesson_fkey FOREIGN KEY (tenant_id, lesson_id)
    REFERENCES public.lessons (tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE public.lesson_drill_attempts (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  drill_id uuid NOT NULL,
  membership_id uuid NOT NULL,
  seed text NOT NULL,
  -- How far the drill's market has run, in market seconds.
  market_second integer NOT NULL DEFAULT 0 CHECK (market_second >= 0),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  account_json jsonb NOT NULL,
  -- Positions opened by an order that met every check (for "close in profit" drills).
  qualifying_position_ids text[] NOT NULL DEFAULT '{}',
  last_checks_json jsonb,
  status text NOT NULL DEFAULT 'IN_PROGRESS'
    CHECK (status IN ('IN_PROGRESS', 'PASSED', 'ENDED')),
  tries integer NOT NULL DEFAULT 1 CHECK (tries >= 1),
  passed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT lesson_drill_attempts_tenant_id_id_key UNIQUE (tenant_id, id),
  -- One attempt per learner per drill; starting again replaces its market.
  CONSTRAINT lesson_drill_attempts_member_key UNIQUE (tenant_id, drill_id, membership_id),
  CONSTRAINT lesson_drill_attempts_drill_fkey FOREIGN KEY (tenant_id, drill_id)
    REFERENCES public.lesson_drills (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT lesson_drill_attempts_membership_fkey FOREIGN KEY (tenant_id, membership_id)
    REFERENCES public.memberships (tenant_id, id) ON DELETE CASCADE
);

CREATE INDEX lesson_drill_attempts_member_idx
  ON public.lesson_drill_attempts (tenant_id, membership_id);

ALTER TABLE public.lesson_drills ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lesson_drills FORCE ROW LEVEL SECURITY;
CREATE POLICY lesson_drills_tenant_isolation ON public.lesson_drills
  FOR ALL TO atlas_app, atlas_worker
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());
CREATE POLICY lesson_drills_platform_scope ON public.lesson_drills
  FOR ALL TO atlas_platform USING (true) WITH CHECK (true);

ALTER TABLE public.lesson_drill_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lesson_drill_attempts FORCE ROW LEVEL SECURITY;
CREATE POLICY lesson_drill_attempts_tenant_isolation ON public.lesson_drill_attempts
  FOR ALL TO atlas_app, atlas_worker
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());
-- The platform role erases a member's rows (app.erase_member()).
CREATE POLICY lesson_drill_attempts_platform_scope ON public.lesson_drill_attempts
  FOR ALL TO atlas_platform USING (true) WITH CHECK (true);

COMMENT ON TABLE public.lesson_drills IS
  'A trading task on a lesson, done in a short simulated market and checked automatically.';
COMMENT ON TABLE public.lesson_drill_attempts IS
  'A learner''s attempt at a lesson drill: its market, virtual account and result.';

COMMIT;
