-- 140: team competitions (client request, 1 Jan 2027).
--
-- An academy can run a competition between batches or teams. The admin names
-- the teams in trading_competitions.teams (null: no teams); each entry keeps
-- its team in trading_competition_participants.team_key. Teams are ranked on
-- their members' average score or average discipline score, never on total
-- profit, so a big team or one lucky trader cannot carry it.
--
-- The team key sits on the entry row, so app.erase_member() already removes
-- it with the entry. Members of the top teams get a 'team_podium' award.

ALTER TABLE public.trading_competitions
  ADD COLUMN teams jsonb;

ALTER TABLE public.trading_competition_participants
  ADD COLUMN team_key text
    CHECK (team_key IS NULL OR team_key ~ '^[a-z0-9_]{1,40}$');

CREATE INDEX trading_competition_participants_team_idx
  ON public.trading_competition_participants (tenant_id, competition_id, team_key)
  WHERE team_key IS NOT NULL;

ALTER TABLE public.trading_competition_awards
  DROP CONSTRAINT trading_competition_awards_award_key_check,
  ADD CONSTRAINT trading_competition_awards_award_key_check CHECK (
    award_key IN (
      'podium', 'merit', 'best_risk_manager', 'most_consistent', 'best_journal',
      'most_improved', 'rule_perfect', 'participation', 'team_podium'
    )
  );
