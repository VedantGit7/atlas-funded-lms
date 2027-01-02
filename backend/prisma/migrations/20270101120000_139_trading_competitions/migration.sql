-- Trading competitions (client request, 1 Jan 2027).
--
-- The academy runs educational trading competitions on a simulated gold
-- (XAU/USD) market with virtual money. Winners are recognised with
-- certificates, badges and a podium place; nobody ever wins money.
--
-- trading_competitions: one competition and every setting the admin chose:
-- entry (free, included with courses or plans, or paid at the admin's price),
-- dates, market hours, the market's scenario plan and its secret seed, the
-- trading rules, qualification, ranking, leaderboard, awards and learning
-- features. The settings live in jsonb because the rules library is large
-- and grows; the API validates each shape. market_seed fixes the whole price
-- path, so the API never returns it to learners while a competition runs.
--
-- trading_competition_participants: one learner's entry and virtual account.
-- account_state is the trading engine's account (balance, open trades, daily
-- figures, rule breaks, behaviour events); state_version guards concurrent
-- orders. Results (metrics, rank, behaviour report) are stored when worked out.
--
-- trading_competition_trades: every closed trade, for the results review,
-- replays and the behaviour report.
--
-- trading_competition_awards: podium places and other awards, with the
-- certificate or badge issued for each.
--
-- Participants, trades and awards are personal data: app.erase_member()
-- deletes them (backend/prisma/sql/functions/132_member_erasure.sql).

BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE public.trading_competitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
  summary text CHECK (summary IS NULL OR length(summary) BETWEEN 1 AND 500),
  description text CHECK (description IS NULL OR length(description) BETWEEN 1 AND 20000),
  cover_image_url text CHECK (cover_image_url IS NULL OR length(cover_image_url) BETWEEN 1 AND 2000),
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'scheduled', 'live', 'review', 'final', 'cancelled')),
  instrument text NOT NULL DEFAULT 'XAUUSD' CHECK (instrument IN ('XAUUSD')),
  entry_type text NOT NULL CHECK (entry_type IN ('free', 'included', 'paid')),
  price_cents integer CHECK (price_cents IS NULL OR price_cents > 0),
  currency text CHECK (currency IS NULL OR currency ~ '^[A-Z]{3}$'),
  included_course_ids uuid[] NOT NULL DEFAULT '{}',
  included_plan_ids uuid[] NOT NULL DEFAULT '{}',
  allowed_countries text[] NOT NULL DEFAULT '{}',
  min_age integer NOT NULL DEFAULT 18 CHECK (min_age BETWEEN 13 AND 99),
  max_participants integer CHECK (max_participants IS NULL OR max_participants BETWEEN 1 AND 100000),
  registration_opens_at timestamptz,
  registration_closes_at timestamptz,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  late_joining boolean NOT NULL DEFAULT true,
  market_hours jsonb NOT NULL,
  market jsonb NOT NULL,
  market_seed text NOT NULL CHECK (length(market_seed) BETWEEN 16 AND 128),
  rules jsonb NOT NULL,
  qualification jsonb NOT NULL,
  ranking_method text NOT NULL DEFAULT 'risk_adjusted' CHECK (
    ranking_method IN (
      'risk_adjusted', 'return_over_drawdown', 'return_percent', 'profit',
      'final_equity', 'closed_profit', 'sharpe', 'sortino', 'judged'
    )
  ),
  tie_break text NOT NULL DEFAULT 'smaller_drawdown'
    CHECK (tie_break IN ('smaller_drawdown', 'reached_first', 'shared_place')),
  leaderboard jsonb NOT NULL,
  awards jsonb NOT NULL,
  learning jsonb NOT NULL,
  review_hours integer NOT NULL DEFAULT 48 CHECK (review_hours BETWEEN 0 AND 336),
  refund_policy text CHECK (refund_policy IS NULL OR length(refund_policy) BETWEEN 1 AND 4000),
  -- When the leaderboard was last worked out (it refreshes at most this often).
  results_computed_at timestamptz,
  results_finalised_at timestamptz,
  finalised_by_membership_id uuid,
  created_by_membership_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT trading_competitions_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT trading_competitions_dates_check CHECK (ends_at > starts_at),
  CONSTRAINT trading_competitions_registration_check CHECK (
    registration_opens_at IS NULL OR registration_closes_at IS NULL
    OR registration_closes_at > registration_opens_at
  ),
  CONSTRAINT trading_competitions_paid_price_check CHECK (
    (entry_type = 'paid' AND price_cents IS NOT NULL AND currency IS NOT NULL)
    OR (entry_type <> 'paid' AND price_cents IS NULL)
  ),
  CONSTRAINT trading_competitions_included_check CHECK (
    entry_type <> 'included' OR cardinality(included_course_ids) + cardinality(included_plan_ids) > 0
  ),
  CONSTRAINT trading_competitions_created_by_fkey
    FOREIGN KEY (tenant_id, created_by_membership_id) REFERENCES public.memberships(tenant_id, id)
    ON DELETE SET NULL (created_by_membership_id),
  CONSTRAINT trading_competitions_finalised_by_fkey
    FOREIGN KEY (tenant_id, finalised_by_membership_id) REFERENCES public.memberships(tenant_id, id)
    ON DELETE SET NULL (finalised_by_membership_id)
);

CREATE INDEX trading_competitions_tenant_status_idx
  ON public.trading_competitions (tenant_id, status, starts_at DESC);

CREATE TABLE public.trading_competition_participants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  competition_id uuid NOT NULL,
  membership_id uuid NOT NULL,
  nickname text NOT NULL CHECK (length(nickname) BETWEEN 2 AND 30),
  status text NOT NULL DEFAULT 'registered' CHECK (
    status IN ('registered', 'active', 'paused_for_day', 'removed_from_ranking', 'disqualified', 'withdrawn')
  ),
  entry_source text NOT NULL CHECK (entry_source IN ('free', 'included', 'paid', 'staff')),
  order_id uuid,
  rules_accepted_at timestamptz NOT NULL,
  quiz_passed_at timestamptz,
  account_state jsonb NOT NULL,
  state_version integer NOT NULL DEFAULT 0 CHECK (state_version >= 0),
  metrics jsonb,
  qualified boolean,
  qualification_reasons jsonb,
  rank integer CHECK (rank IS NULL OR rank >= 1),
  score numeric(14, 4),
  behaviour_report jsonb,
  judged_score numeric(5, 2) CHECK (judged_score IS NULL OR judged_score BETWEEN 0 AND 100),
  judged_note text CHECK (judged_note IS NULL OR length(judged_note) BETWEEN 1 AND 4000),
  reflection text CHECK (reflection IS NULL OR length(reflection) BETWEEN 1 AND 8000),
  flagged_for_review boolean NOT NULL DEFAULT false,
  review_note text CHECK (review_note IS NULL OR length(review_note) BETWEEN 1 AND 4000),
  disqualified_reason text CHECK (disqualified_reason IS NULL OR length(disqualified_reason) BETWEEN 1 AND 1000),
  joined_at timestamptz NOT NULL DEFAULT now(),
  last_traded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT trading_competition_participants_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT trading_competition_participants_member_key UNIQUE (tenant_id, competition_id, membership_id),
  CONSTRAINT trading_competition_participants_competition_fkey
    FOREIGN KEY (tenant_id, competition_id) REFERENCES public.trading_competitions(tenant_id, id)
    ON DELETE CASCADE,
  CONSTRAINT trading_competition_participants_membership_id_tenant_fkey
    FOREIGN KEY (tenant_id, membership_id) REFERENCES public.memberships(tenant_id, id)
    ON DELETE CASCADE
);

-- Nicknames are unique within a competition, ignoring case.
CREATE UNIQUE INDEX trading_competition_participants_nickname_key
  ON public.trading_competition_participants (tenant_id, competition_id, lower(nickname));
CREATE INDEX trading_competition_participants_rank_idx
  ON public.trading_competition_participants (tenant_id, competition_id, rank);
CREATE INDEX trading_competition_participants_member_idx
  ON public.trading_competition_participants (tenant_id, membership_id);

CREATE TABLE public.trading_competition_trades (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  competition_id uuid NOT NULL,
  participant_id uuid NOT NULL,
  position_ref text NOT NULL CHECK (length(position_ref) BETWEEN 1 AND 20),
  side text NOT NULL CHECK (side IN ('buy', 'sell')),
  lots numeric(10, 2) NOT NULL CHECK (lots > 0),
  entry_price numeric(14, 2) NOT NULL CHECK (entry_price > 0),
  exit_price numeric(14, 2) NOT NULL CHECK (exit_price > 0),
  stop_loss numeric(14, 2),
  take_profit numeric(14, 2),
  opened_second integer NOT NULL CHECK (opened_second >= 0),
  closed_second integer NOT NULL CHECK (closed_second >= opened_second),
  opened_day integer NOT NULL CHECK (opened_day >= 0),
  closed_day integer NOT NULL CHECK (closed_day >= opened_day),
  opened_at timestamptz NOT NULL,
  closed_at timestamptz NOT NULL,
  profit numeric(14, 2) NOT NULL,
  close_reason text NOT NULL CHECK (
    close_reason IN (
      'manual', 'stop_loss', 'take_profit', 'daily_loss_limit', 'overall_loss_limit',
      'stop_out', 'market_break', 'competition_end'
    )
  ),
  note text CHECK (note IS NULL OR length(note) BETWEEN 1 AND 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT trading_competition_trades_position_key UNIQUE (tenant_id, participant_id, position_ref),
  CONSTRAINT trading_competition_trades_competition_fkey
    FOREIGN KEY (tenant_id, competition_id) REFERENCES public.trading_competitions(tenant_id, id)
    ON DELETE CASCADE,
  CONSTRAINT trading_competition_trades_participant_fkey
    FOREIGN KEY (tenant_id, participant_id) REFERENCES public.trading_competition_participants(tenant_id, id)
    ON DELETE CASCADE
);

CREATE INDEX trading_competition_trades_competition_idx
  ON public.trading_competition_trades (tenant_id, competition_id, closed_second);

CREATE TABLE public.trading_competition_awards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  competition_id uuid NOT NULL,
  participant_id uuid NOT NULL,
  award_key text NOT NULL CHECK (
    award_key IN (
      'podium', 'merit', 'best_risk_manager', 'most_consistent', 'best_journal',
      'most_improved', 'rule_perfect', 'participation'
    )
  ),
  place integer CHECK (place IS NULL OR place >= 1),
  certificate_id uuid,
  badge_award_id uuid,
  awarded_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT trading_competition_awards_key UNIQUE (tenant_id, competition_id, participant_id, award_key),
  CONSTRAINT trading_competition_awards_competition_fkey
    FOREIGN KEY (tenant_id, competition_id) REFERENCES public.trading_competitions(tenant_id, id)
    ON DELETE CASCADE,
  CONSTRAINT trading_competition_awards_participant_fkey
    FOREIGN KEY (tenant_id, participant_id) REFERENCES public.trading_competition_participants(tenant_id, id)
    ON DELETE CASCADE
);

CREATE INDEX trading_competition_awards_competition_idx
  ON public.trading_competition_awards (tenant_id, competition_id, award_key, place);

-- Row level security: each academy sees only its own rows.
ALTER TABLE public.trading_competitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trading_competitions FORCE ROW LEVEL SECURITY;
CREATE POLICY trading_competitions_tenant_isolation ON public.trading_competitions
  FOR ALL TO atlas_app, atlas_worker
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());
CREATE POLICY trading_competitions_platform_scope ON public.trading_competitions
  FOR ALL TO atlas_platform USING (true) WITH CHECK (true);

ALTER TABLE public.trading_competition_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trading_competition_participants FORCE ROW LEVEL SECURITY;
CREATE POLICY trading_competition_participants_tenant_isolation ON public.trading_competition_participants
  FOR ALL TO atlas_app, atlas_worker
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());
-- The platform role erases a member's rows (app.erase_member()).
CREATE POLICY trading_competition_participants_platform_scope ON public.trading_competition_participants
  FOR ALL TO atlas_platform USING (true) WITH CHECK (true);

ALTER TABLE public.trading_competition_trades ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trading_competition_trades FORCE ROW LEVEL SECURITY;
CREATE POLICY trading_competition_trades_tenant_isolation ON public.trading_competition_trades
  FOR ALL TO atlas_app, atlas_worker
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());
CREATE POLICY trading_competition_trades_platform_scope ON public.trading_competition_trades
  FOR ALL TO atlas_platform USING (true) WITH CHECK (true);

ALTER TABLE public.trading_competition_awards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trading_competition_awards FORCE ROW LEVEL SECURITY;
CREATE POLICY trading_competition_awards_tenant_isolation ON public.trading_competition_awards
  FOR ALL TO atlas_app, atlas_worker
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());
CREATE POLICY trading_competition_awards_platform_scope ON public.trading_competition_awards
  FOR ALL TO atlas_platform USING (true) WITH CHECK (true);

COMMENT ON TABLE public.trading_competitions IS
  'An educational trading competition on a simulated gold market: entry, dates, market plan, rules, ranking and awards. Never money prizes.';
COMMENT ON COLUMN public.trading_competitions.market_seed IS
  'Secret seed that fixes the simulated price path. Never returned to learners while the competition runs.';
COMMENT ON TABLE public.trading_competition_participants IS
  'A learner''s entry in a trading competition, with their virtual account and results.';
COMMENT ON TABLE public.trading_competition_trades IS
  'A closed trade in a trading competition, kept for the results review, replays and the behaviour report.';
COMMENT ON TABLE public.trading_competition_awards IS
  'A podium place or other award in a trading competition, with the certificate or badge issued.';

COMMIT;
