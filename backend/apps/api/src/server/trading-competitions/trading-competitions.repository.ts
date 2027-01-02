import type { TenantTx } from "@atlas/db";
import type { StoredAccount } from "./trading-competitions.market";
import type { CompetitionSettings } from "./trading-competitions.schemas";

/**
 * Storage for trading competitions (migration 139). Row level security keeps
 * academies apart; learner queries also filter by the learner's membership.
 */

export type CompetitionRow = {
  id: string;
  status: "draft" | "scheduled" | "live" | "review" | "final" | "cancelled";
  title: string;
  summary: string | null;
  description: string | null;
  cover_image_url: string | null;
  entry_type: "free" | "included" | "paid";
  price_cents: number | null;
  currency: string | null;
  included_course_ids: string[];
  included_plan_ids: string[];
  min_age: number;
  max_participants: number | null;
  registration_opens_at: Date | null;
  registration_closes_at: Date | null;
  starts_at: Date;
  ends_at: Date;
  late_joining: boolean;
  market_hours: unknown;
  market: unknown;
  market_seed: string;
  rules: unknown;
  qualification: unknown;
  ranking_method: string;
  tie_break: string;
  leaderboard: unknown;
  awards: unknown;
  learning: unknown;
  /** Team set-up (migration 140); null when there are no teams. */
  teams: unknown;
  review_hours: number;
  refund_policy: string | null;
  results_computed_at: Date | null;
  results_finalised_at: Date | null;
  created_at: Date;
  updated_at: Date;
};

export type AwardRow = {
  id: string;
  participant_id: string;
  award_key: string;
  place: number | null;
  certificate_id: string | null;
  badge_award_id: string | null;
};

export type CountsRow = { participants: number; active: number; flagged: number };

export type ParticipantRow = {
  id: string;
  competition_id: string;
  membership_id: string;
  nickname: string;
  status:
    | "registered"
    | "active"
    | "paused_for_day"
    | "removed_from_ranking"
    | "disqualified"
    | "withdrawn";
  entry_source: "free" | "included" | "paid" | "staff";
  rules_accepted_at: Date;
  quiz_passed_at: Date | null;
  account_state: StoredAccount;
  state_version: number;
  metrics: unknown;
  qualified: boolean | null;
  qualification_reasons: unknown;
  rank: number | null;
  score: number | null;
  behaviour_report: unknown;
  judged_score: number | null;
  judged_note: string | null;
  reflection: string | null;
  flagged_for_review: boolean;
  review_note: string | null;
  disqualified_reason: string | null;
  team_key: string | null;
  joined_at: Date;
  last_traded_at: Date | null;
  display_name: string | null;
};

export type TradeInsert = {
  positionRef: string;
  side: "buy" | "sell";
  lots: number;
  entryPrice: number;
  exitPrice: number;
  stopLoss: number | null;
  takeProfit: number | null;
  openedSecond: number;
  closedSecond: number;
  openedDay: number;
  closedDay: number;
  openedAt: Date;
  closedAt: Date;
  profit: number;
  closeReason: string;
  note: string | null;
};

const COMPETITION_COLUMNS = `
  c.id::text, c.status, c.title, c.summary, c.description, c.cover_image_url, c.entry_type,
  c.price_cents, c.currency, c.included_course_ids::text[] AS included_course_ids,
  c.included_plan_ids::text[] AS included_plan_ids, c.min_age, c.max_participants,
  c.registration_opens_at, c.registration_closes_at, c.starts_at, c.ends_at, c.late_joining,
  c.market_hours, c.market, c.market_seed, c.rules, c.qualification, c.ranking_method, c.tie_break,
  c.leaderboard, c.awards, c.learning, c.teams, c.review_hours, c.refund_policy, c.results_computed_at,
  c.results_finalised_at, c.created_at, c.updated_at
`;

const PARTICIPANT_COLUMNS = `
  p.id::text, p.competition_id::text, p.membership_id::text, p.nickname, p.status, p.entry_source,
  p.rules_accepted_at, p.quiz_passed_at, p.account_state, p.state_version, p.metrics, p.qualified,
  p.qualification_reasons, p.rank, p.score::float8 AS score, p.behaviour_report,
  p.judged_score::float8 AS judged_score, p.judged_note, p.reflection, p.flagged_for_review,
  p.review_note, p.disqualified_reason, p.team_key, p.joined_at, p.last_traded_at,
  mp.display_name
`;

const PARTICIPANT_FROM = `
  FROM trading_competition_participants p
  LEFT JOIN member_profiles mp
    ON mp.tenant_id = p.tenant_id AND mp.membership_id = p.membership_id AND mp.deleted_at IS NULL
`;

function settingsParams(settings: CompetitionSettings): unknown[] {
  return [
    settings.title,
    settings.summary,
    settings.description,
    settings.coverImageUrl,
    settings.entryType,
    settings.priceCents,
    settings.currency,
    settings.includedCourseIds,
    settings.includedPlanIds,
    settings.minAge,
    settings.maxParticipants,
    settings.registrationOpensAt,
    settings.registrationClosesAt,
    settings.startsAt,
    settings.endsAt,
    settings.lateJoining,
    JSON.stringify(settings.marketHours),
    JSON.stringify(settings.market),
    JSON.stringify(settings.rules),
    JSON.stringify(settings.qualification),
    settings.rankingMethod,
    settings.tieBreak,
    JSON.stringify(settings.leaderboard),
    JSON.stringify(settings.awards),
    JSON.stringify(settings.learning),
    // Stored only when teams are on, so "no teams" stays null in the table.
    settings.teams.enabled ? JSON.stringify(settings.teams) : null,
    settings.reviewHours,
    settings.refundPolicy,
  ];
}

/** The settings columns and casts, in the order settingsParams() gives them. */
const SETTINGS_COLUMNS: ReadonlyArray<readonly [string, string]> = [
  ["title", ""],
  ["summary", ""],
  ["description", ""],
  ["cover_image_url", ""],
  ["entry_type", ""],
  ["price_cents", "::int"],
  ["currency", ""],
  ["included_course_ids", "::uuid[]"],
  ["included_plan_ids", "::uuid[]"],
  ["min_age", "::int"],
  ["max_participants", "::int"],
  ["registration_opens_at", "::timestamptz"],
  ["registration_closes_at", "::timestamptz"],
  ["starts_at", "::timestamptz"],
  ["ends_at", "::timestamptz"],
  ["late_joining", "::boolean"],
  ["market_hours", "::jsonb"],
  ["market", "::jsonb"],
  ["rules", "::jsonb"],
  ["qualification", "::jsonb"],
  ["ranking_method", ""],
  ["tie_break", ""],
  ["leaderboard", "::jsonb"],
  ["awards", "::jsonb"],
  ["learning", "::jsonb"],
  ["teams", "::jsonb"],
  ["review_hours", "::int"],
  ["refund_policy", ""],
];

/** `column = $n::cast` for every settings column, numbered from $<offset+1>. */
function settingsAssignments(offset: number): string {
  return SETTINGS_COLUMNS.map(
    ([column, cast], index) => `${column} = $${offset + index + 1}${cast}`,
  ).join(", ");
}

export type RecordRow = {
  membership_id: string;
  nickname: string;
  display_name: string | null;
  names: "nickname" | "real_name" | "masked" | null;
  competition_id: string | null;
  competition_title: string | null;
  achieved_at: Date;
  value: number;
};

/** Finished, confirmed entries: the rows every record is drawn from. */
const RECORD_FROM = `
  FROM trading_competition_participants p
  JOIN trading_competitions c ON c.tenant_id = p.tenant_id AND c.id = p.competition_id
  LEFT JOIN member_profiles mp
    ON mp.tenant_id = p.tenant_id AND mp.membership_id = p.membership_id AND mp.deleted_at IS NULL
  WHERE c.status = 'final' AND p.status <> 'withdrawn'
`;

/** The single-competition figures a record can be set on. Fixed SQL, never user input. */
export const SINGLE_RECORD_SQL = {
  discipline_score: {
    value: "(p.behaviour_report->>'disciplineScore')::float8",
    where: "p.qualified AND p.behaviour_report->>'disciplineScore' IS NOT NULL",
    best: "DESC",
  },
  risk_adjusted: {
    value: "(p.metrics->>'returnOverDrawdown')::float8",
    where: "p.qualified AND (p.metrics->>'profit')::float8 > 0",
    best: "DESC",
  },
  smallest_drop: {
    value: "(p.metrics->>'maxDrawdownPercent')::float8",
    where: "p.qualified AND (p.metrics->>'profit')::float8 > 0",
    best: "ASC",
  },
  win_streak: {
    value: "(p.metrics->>'longestWinStreak')::float8",
    where: "p.qualified AND (p.metrics->>'longestWinStreak')::int > 0",
    best: "DESC",
  },
} as const;

/** The records added up across competitions: what each entry counts towards. */
export const COUNTED_RECORD_SQL = {
  podium_finishes: `EXISTS (SELECT 1 FROM trading_competition_awards a
    WHERE a.participant_id = p.id AND a.award_key = 'podium')`,
  rule_perfect_finishes: `EXISTS (SELECT 1 FROM trading_competition_awards a
    WHERE a.participant_id = p.id AND a.award_key = 'rule_perfect')`,
  competitions_finished: "p.status <> 'disqualified' AND p.metrics IS NOT NULL",
} as const;

export const tradingCompetitionsRepository = {
  async listCompetitions(tx: TenantTx): Promise<Array<CompetitionRow & CountsRow>> {
    return tx.$queryRawUnsafe(
      `SELECT ${COMPETITION_COLUMNS},
              (SELECT count(*)::int FROM trading_competition_participants p
                 WHERE p.competition_id = c.id AND p.status <> 'withdrawn') AS participants,
              (SELECT count(*)::int FROM trading_competition_participants p
                 WHERE p.competition_id = c.id AND p.status IN ('active', 'paused_for_day')) AS active,
              (SELECT count(*)::int FROM trading_competition_participants p
                 WHERE p.competition_id = c.id AND p.flagged_for_review) AS flagged
       FROM trading_competitions c
       ORDER BY c.starts_at DESC, c.created_at DESC
       LIMIT 500`,
    );
  },

  async findCompetition(tx: TenantTx, id: string, lock = false): Promise<CompetitionRow | null> {
    const rows = await tx.$queryRawUnsafe<CompetitionRow[]>(
      `SELECT ${COMPETITION_COLUMNS} FROM trading_competitions c WHERE c.id = $1::uuid ${lock ? "FOR UPDATE" : ""}`,
      id,
    );
    return rows[0] ?? null;
  },

  /** Locks the competition unless someone else holds it; false when they do. */
  async tryLockCompetition(tx: TenantTx, id: string): Promise<boolean> {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id::text FROM trading_competitions WHERE id = ${id}::uuid FOR UPDATE SKIP LOCKED`;
    return rows.length > 0;
  },

  async counts(tx: TenantTx, id: string): Promise<CountsRow> {
    const rows = await tx.$queryRaw<CountsRow[]>`
      SELECT count(*) FILTER (WHERE status <> 'withdrawn')::int AS participants,
             count(*) FILTER (WHERE status IN ('active', 'paused_for_day'))::int AS active,
             count(*) FILTER (WHERE flagged_for_review)::int AS flagged
      FROM trading_competition_participants
      WHERE competition_id = ${id}::uuid`;
    return rows[0] ?? { participants: 0, active: 0, flagged: 0 };
  },

  /** How many entries each team has, leaving out withdrawn ones. */
  async teamCounts(tx: TenantTx, id: string): Promise<Map<string, number>> {
    const rows = await tx.$queryRaw<Array<{ team_key: string; members: number }>>`
      SELECT team_key, count(*)::int AS members
      FROM trading_competition_participants
      WHERE competition_id = ${id}::uuid AND team_key IS NOT NULL AND status <> 'withdrawn'
      GROUP BY team_key`;
    return new Map(rows.map((row) => [row.team_key, row.members]));
  },

  async insertCompetition(
    tx: TenantTx,
    tenantId: string,
    membershipId: string,
    settings: CompetitionSettings,
    seed: string,
  ): Promise<string> {
    const columns = SETTINGS_COLUMNS.map(([column]) => column).join(", ");
    const values = SETTINGS_COLUMNS.map(([, cast], index) => `$${index + 4}${cast}`).join(", ");
    const rows = await tx.$queryRawUnsafe<Array<{ id: string }>>(
      `INSERT INTO trading_competitions (tenant_id, created_by_membership_id, market_seed, ${columns})
       VALUES ($1::uuid, $2::uuid, $3, ${values})
       RETURNING id::text`,
      tenantId,
      membershipId,
      seed,
      ...settingsParams(settings),
    );
    const id = rows[0]?.id;
    if (!id) throw new Error("Competition insert returned no row.");
    return id;
  },

  async updateCompetition(tx: TenantTx, id: string, settings: CompetitionSettings): Promise<void> {
    await tx.$executeRawUnsafe(
      `UPDATE trading_competitions SET ${settingsAssignments(1)}, updated_at = now() WHERE id = $1::uuid`,
      id,
      ...settingsParams(settings),
    );
  },

  async setStatus(
    tx: TenantTx,
    id: string,
    status: CompetitionRow["status"],
    finalisedBy: string | null = null,
  ): Promise<void> {
    await tx.$executeRaw`
      UPDATE trading_competitions
      SET status = ${status},
          results_finalised_at = CASE WHEN ${status} = 'final' THEN now() ELSE results_finalised_at END,
          finalised_by_membership_id = CASE WHEN ${status} = 'final' THEN ${finalisedBy}::uuid
                                            ELSE finalised_by_membership_id END,
          updated_at = now()
      WHERE id = ${id}::uuid`;
  },

  /** Records a time-driven change (scheduled → live → review) without touching updated_at. */
  async applyTimedStatus(
    tx: TenantTx,
    id: string,
    status: CompetitionRow["status"],
  ): Promise<void> {
    await tx.$executeRaw`
      UPDATE trading_competitions SET status = ${status}
      WHERE id = ${id}::uuid AND status IN ('scheduled', 'live', 'review') AND status <> ${status}`;
  },

  async setResultsComputed(tx: TenantTx, id: string): Promise<void> {
    await tx.$executeRaw`UPDATE trading_competitions SET results_computed_at = now() WHERE id = ${id}::uuid`;
  },

  /** Competitions a learner can see (never drafts or cancelled ones), with their own entry. */
  async listVisible(
    tx: TenantTx,
    membershipId: string,
  ): Promise<Array<CompetitionRow & { participants: number; my_participant_id: string | null }>> {
    return tx.$queryRawUnsafe(
      `SELECT ${COMPETITION_COLUMNS},
              (SELECT count(*)::int FROM trading_competition_participants p
                 WHERE p.competition_id = c.id AND p.status <> 'withdrawn') AS participants,
              (SELECT p.id::text FROM trading_competition_participants p
                 WHERE p.competition_id = c.id AND p.membership_id = $1::uuid) AS my_participant_id
       FROM trading_competitions c
       WHERE c.status IN ('scheduled', 'live', 'review', 'final')
       ORDER BY c.starts_at DESC
       LIMIT 200`,
      membershipId,
    );
  },

  async findParticipantForMember(
    tx: TenantTx,
    competitionId: string,
    membershipId: string,
    lock = false,
  ): Promise<ParticipantRow | null> {
    const rows = await tx.$queryRawUnsafe<ParticipantRow[]>(
      `SELECT ${PARTICIPANT_COLUMNS} ${PARTICIPANT_FROM}
       WHERE p.competition_id = $1::uuid AND p.membership_id = $2::uuid
       ${lock ? "FOR UPDATE OF p" : ""}`,
      competitionId,
      membershipId,
    );
    return rows[0] ?? null;
  },

  async findParticipant(
    tx: TenantTx,
    competitionId: string,
    participantId: string,
  ): Promise<ParticipantRow | null> {
    const rows = await tx.$queryRawUnsafe<ParticipantRow[]>(
      `SELECT ${PARTICIPANT_COLUMNS} ${PARTICIPANT_FROM}
       WHERE p.competition_id = $1::uuid AND p.id = $2::uuid`,
      competitionId,
      participantId,
    );
    return rows[0] ?? null;
  },

  async listParticipants(tx: TenantTx, competitionId: string): Promise<ParticipantRow[]> {
    return tx.$queryRawUnsafe<ParticipantRow[]>(
      `SELECT ${PARTICIPANT_COLUMNS} ${PARTICIPANT_FROM}
       WHERE p.competition_id = $1::uuid AND p.status <> 'withdrawn'
       ORDER BY p.rank NULLS LAST, p.joined_at
       LIMIT 20000`,
      competitionId,
    );
  },

  async nicknameTaken(tx: TenantTx, competitionId: string, nickname: string): Promise<boolean> {
    const rows = await tx.$queryRaw<Array<{ taken: boolean }>>`
      SELECT EXISTS (
        SELECT 1 FROM trading_competition_participants
        WHERE competition_id = ${competitionId}::uuid AND lower(nickname) = lower(${nickname})
      ) AS taken`;
    return rows[0]?.taken ?? false;
  },

  async insertParticipant(
    tx: TenantTx,
    args: {
      tenantId: string;
      competitionId: string;
      membershipId: string;
      nickname: string;
      status: ParticipantRow["status"];
      entrySource: ParticipantRow["entry_source"];
      quizPassed: boolean;
      account: StoredAccount;
      teamKey: string | null;
    },
  ): Promise<string> {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      INSERT INTO trading_competition_participants
        (tenant_id, competition_id, membership_id, nickname, status, entry_source,
         rules_accepted_at, quiz_passed_at, account_state, team_key)
      VALUES (${args.tenantId}::uuid, ${args.competitionId}::uuid, ${args.membershipId}::uuid,
              ${args.nickname}, ${args.status}, ${args.entrySource}, now(),
              CASE WHEN ${args.quizPassed} THEN now() ELSE NULL END,
              ${JSON.stringify(args.account)}::jsonb, ${args.teamKey})
      RETURNING id::text`;
    const id = rows[0]?.id;
    if (!id) throw new Error("Participant insert returned no row.");
    return id;
  },

  /** Saves an account if nobody changed it since it was read. Returns false on a clash. */
  async saveAccount(
    tx: TenantTx,
    participantId: string,
    expectedVersion: number,
    account: StoredAccount,
    status: ParticipantRow["status"],
    traded: boolean,
  ): Promise<boolean> {
    const updated = await tx.$executeRaw`
      UPDATE trading_competition_participants
      SET account_state = ${JSON.stringify(account)}::jsonb,
          state_version = state_version + 1,
          status = CASE WHEN status IN ('disqualified', 'withdrawn') THEN status ELSE ${status} END,
          last_traded_at = CASE WHEN ${traded} THEN now() ELSE last_traded_at END,
          updated_at = now()
      WHERE id = ${participantId}::uuid AND state_version = ${expectedVersion}`;
    return updated === 1;
  },

  /**
   * Gives every waiting entry a fresh account under new rules. Only used
   * before the start, when nobody can have traded.
   */
  async resetWaitingAccounts(
    tx: TenantTx,
    competitionId: string,
    account: StoredAccount,
  ): Promise<void> {
    await tx.$executeRaw`
      UPDATE trading_competition_participants
      SET account_state = ${JSON.stringify(account)}::jsonb,
          state_version = state_version + 1,
          updated_at = now()
      WHERE competition_id = ${competitionId}::uuid AND status = 'registered'`;
  },

  async saveResults(
    tx: TenantTx,
    participantId: string,
    results: {
      metrics: unknown;
      qualified: boolean;
      reasons: string[];
      rank: number | null;
      score: number | null;
      behaviour: unknown;
    },
  ): Promise<void> {
    await tx.$executeRaw`
      UPDATE trading_competition_participants
      SET metrics = ${JSON.stringify(results.metrics)}::jsonb,
          qualified = ${results.qualified},
          qualification_reasons = ${JSON.stringify(results.reasons)}::jsonb,
          rank = ${results.rank}::int,
          score = ${results.score}::numeric,
          behaviour_report = ${JSON.stringify(results.behaviour)}::jsonb
      WHERE id = ${participantId}::uuid`;
  },

  async insertTrades(
    tx: TenantTx,
    tenantId: string,
    competitionId: string,
    participantId: string,
    trades: TradeInsert[],
  ): Promise<void> {
    for (const trade of trades) {
      await tx.$executeRaw`
        INSERT INTO trading_competition_trades
          (tenant_id, competition_id, participant_id, position_ref, side, lots, entry_price,
           exit_price, stop_loss, take_profit, opened_second, closed_second, opened_day, closed_day,
           opened_at, closed_at, profit, close_reason, note)
        VALUES (${tenantId}::uuid, ${competitionId}::uuid, ${participantId}::uuid, ${trade.positionRef},
                ${trade.side}, ${trade.lots}::numeric, ${trade.entryPrice}::numeric,
                ${trade.exitPrice}::numeric, ${trade.stopLoss}::numeric, ${trade.takeProfit}::numeric,
                ${trade.openedSecond}::int, ${trade.closedSecond}::int, ${trade.openedDay}::int,
                ${trade.closedDay}::int, ${trade.openedAt}, ${trade.closedAt}, ${trade.profit}::numeric,
                ${trade.closeReason}, ${trade.note})
        ON CONFLICT (tenant_id, participant_id, position_ref) DO NOTHING`;
    }
  },

  async updateReview(
    tx: TenantTx,
    participantId: string,
    change: {
      flaggedForReview?: boolean | undefined;
      reviewNote?: string | null | undefined;
      judgedScore?: number | null | undefined;
      judgedNote?: string | null | undefined;
      status?: ParticipantRow["status"] | undefined;
      disqualifiedReason?: string | null | undefined;
      teamKey?: string | null | undefined;
    },
  ): Promise<void> {
    await tx.$executeRaw`
      UPDATE trading_competition_participants
      SET flagged_for_review = COALESCE(${change.flaggedForReview ?? null}::boolean, flagged_for_review),
          review_note = CASE WHEN ${change.reviewNote !== undefined} THEN ${change.reviewNote ?? null} ELSE review_note END,
          judged_score = CASE WHEN ${change.judgedScore !== undefined}
                              THEN ${change.judgedScore ?? null}::numeric ELSE judged_score END,
          judged_note = CASE WHEN ${change.judgedNote !== undefined} THEN ${change.judgedNote ?? null} ELSE judged_note END,
          status = COALESCE(${change.status ?? null}, status),
          disqualified_reason = CASE WHEN ${change.disqualifiedReason !== undefined}
                                     THEN ${change.disqualifiedReason ?? null} ELSE disqualified_reason END,
          team_key = CASE WHEN ${change.teamKey !== undefined} THEN ${change.teamKey ?? null} ELSE team_key END,
          updated_at = now()
      WHERE id = ${participantId}::uuid`;
  },

  async saveReflection(tx: TenantTx, participantId: string, reflection: string): Promise<void> {
    await tx.$executeRaw`
      UPDATE trading_competition_participants SET reflection = ${reflection}, updated_at = now()
      WHERE id = ${participantId}::uuid`;
  },

  async replaceAwards(
    tx: TenantTx,
    tenantId: string,
    competitionId: string,
    awards: Array<{ participantId: string; key: string; place: number | null }>,
  ): Promise<void> {
    await tx.$executeRaw`DELETE FROM trading_competition_awards WHERE competition_id = ${competitionId}::uuid`;
    for (const award of awards) {
      await tx.$executeRaw`
        INSERT INTO trading_competition_awards (tenant_id, competition_id, participant_id, award_key, place)
        VALUES (${tenantId}::uuid, ${competitionId}::uuid, ${award.participantId}::uuid, ${award.key},
                ${award.place}::int)`;
    }
  },

  async listAwards(tx: TenantTx, competitionId: string): Promise<AwardRow[]> {
    return tx.$queryRaw<AwardRow[]>`
      SELECT id::text, participant_id::text, award_key, place, certificate_id::text,
             badge_award_id::text
      FROM trading_competition_awards
      WHERE competition_id = ${competitionId}::uuid
      ORDER BY award_key, place NULLS LAST`;
  },

  /** Podium places for several competitions at once, with each winner's names. */
  async listPodiums(
    tx: TenantTx,
    competitionIds: string[],
  ): Promise<
    Array<{ competition_id: string; place: number; nickname: string; display_name: string | null }>
  > {
    if (competitionIds.length === 0) return [];
    return tx.$queryRaw`
      SELECT a.competition_id::text, a.place, p.nickname, mp.display_name
      FROM trading_competition_awards a
      JOIN trading_competition_participants p
        ON p.tenant_id = a.tenant_id AND p.id = a.participant_id
      LEFT JOIN member_profiles mp
        ON mp.tenant_id = p.tenant_id AND mp.membership_id = p.membership_id
       AND mp.deleted_at IS NULL
      WHERE a.competition_id = ANY(${competitionIds}::uuid[])
        AND a.award_key = 'podium' AND a.place IS NOT NULL
      ORDER BY a.competition_id, a.place`;
  },

  /** Confirmed competitions, for the records page. */
  async countFinalCompetitions(tx: TenantTx): Promise<number> {
    const rows = await tx.$queryRaw<Array<{ count: number }>>`
      SELECT count(*)::int AS count FROM trading_competitions WHERE status = 'final'`;
    return rows[0]?.count ?? 0;
  },

  /**
   * The best single-competition entry for a record, and the learner's own best.
   * Ties go to whoever set it first.
   */
  async singleRecord(
    tx: TenantTx,
    key: keyof typeof SINGLE_RECORD_SQL,
    membershipId: string,
  ): Promise<{ holder: RecordRow | null; myBest: number | null }> {
    const { value, where, best } = SINGLE_RECORD_SQL[key];
    const holders = await tx.$queryRawUnsafe<RecordRow[]>(
      `SELECT p.membership_id::text, p.nickname, mp.display_name, c.leaderboard->>'names' AS names,
              c.id::text AS competition_id, c.title AS competition_title, c.ends_at AS achieved_at,
              ${value} AS value
       ${RECORD_FROM} AND ${where}
       ORDER BY ${value} ${best}, c.ends_at ASC, p.joined_at ASC
       LIMIT 1`,
    );
    const mine = await tx.$queryRawUnsafe<Array<{ value: number | null }>>(
      `SELECT ${best === "DESC" ? "max" : "min"}(${value}) AS value
       ${RECORD_FROM} AND ${where} AND p.membership_id = $1::uuid`,
      membershipId,
    );
    return { holder: holders[0] ?? null, myBest: mine[0]?.value ?? null };
  },

  /** The member with the most entries that count towards a record, and the learner's own count. */
  async countedRecord(
    tx: TenantTx,
    key: keyof typeof COUNTED_RECORD_SQL,
    membershipId: string,
  ): Promise<{ holder: RecordRow | null; myBest: number | null }> {
    const where = COUNTED_RECORD_SQL[key];
    // The name shown is the one from the member's latest competition.
    const holders = await tx.$queryRawUnsafe<RecordRow[]>(
      `SELECT p.membership_id::text,
              (array_agg(p.nickname ORDER BY c.ends_at DESC))[1] AS nickname,
              max(mp.display_name) AS display_name,
              (array_agg(c.leaderboard->>'names' ORDER BY c.ends_at DESC))[1] AS names,
              NULL::text AS competition_id, NULL::text AS competition_title,
              max(c.ends_at) AS achieved_at, count(*)::float8 AS value
       ${RECORD_FROM} AND ${where}
       GROUP BY p.membership_id
       ORDER BY count(*) DESC, max(c.ends_at) ASC
       LIMIT 1`,
    );
    const mine = await tx.$queryRawUnsafe<Array<{ value: number }>>(
      `SELECT count(*)::float8 AS value ${RECORD_FROM} AND ${where} AND p.membership_id = $1::uuid`,
      membershipId,
    );
    const myCount = mine[0]?.value ?? 0;
    return { holder: holders[0] ?? null, myBest: myCount > 0 ? myCount : null };
  },

  /** Awards still missing a certificate or badge, with who receives them. */
  async listAwardsToIssue(
    tx: TenantTx,
    competitionId: string,
  ): Promise<
    Array<AwardRow & { membership_id: string; nickname: string; team_key: string | null }>
  > {
    return tx.$queryRaw`
      SELECT a.id::text, a.participant_id::text, a.award_key, a.place, a.certificate_id::text,
             a.badge_award_id::text, p.membership_id::text, p.nickname, p.team_key
      FROM trading_competition_awards a
      JOIN trading_competition_participants p ON p.id = a.participant_id
      WHERE a.competition_id = ${competitionId}::uuid
        AND (a.certificate_id IS NULL OR a.badge_award_id IS NULL)
      ORDER BY a.place NULLS LAST, a.award_key, p.nickname`;
  },

  async setAwardCertificate(tx: TenantTx, awardId: string, certificateId: string): Promise<void> {
    await tx.$executeRaw`
      UPDATE trading_competition_awards SET certificate_id = ${certificateId}::uuid
      WHERE id = ${awardId}::uuid`;
  },

  async setAwardBadge(tx: TenantTx, awardId: string, badgeAwardId: string): Promise<void> {
    await tx.$executeRaw`
      UPDATE trading_competition_awards SET badge_award_id = ${badgeAwardId}::uuid
      WHERE id = ${awardId}::uuid`;
  },

  /** A recent unpaid checkout for this competition (the payment may still be confirming). */
  async hasPendingEntryPayment(
    tx: TenantTx,
    membershipId: string,
    competitionId: string,
  ): Promise<boolean> {
    const rows = await tx.$queryRaw<Array<{ pending: boolean }>>`
      SELECT EXISTS (
        SELECT 1 FROM payment_orders
        WHERE membership_id = ${membershipId}::uuid
          AND status = 'pending'
          AND left(external_id, 8) <> 'pending_'
          AND metadata_json->>'kind' = 'trading_competition_checkout'
          AND metadata_json->>'competitionId' = ${competitionId}
          AND created_at > now() - interval '30 minutes'
      ) AS pending`;
    return rows[0]?.pending ?? false;
  },

  /** Does the member have an active enrolment in any of these courses, or an active plan? */
  async hasIncludedAccess(
    tx: TenantTx,
    membershipId: string,
    courseIds: string[],
    planIds: string[],
  ): Promise<boolean> {
    const rows = await tx.$queryRaw<Array<{ ok: boolean }>>`
      SELECT (
        EXISTS (
          SELECT 1 FROM enrollments e
          WHERE e.membership_id = ${membershipId}::uuid
            AND e.course_id = ANY(${courseIds}::uuid[])
            AND e.status = 'active'
            AND (e.expires_at IS NULL OR e.expires_at > now())
        )
        OR EXISTS (
          SELECT 1 FROM learner_subscription_enrollments s
          WHERE s.membership_id = ${membershipId}::uuid
            AND s.plan_id = ANY(${planIds}::uuid[])
            AND s.status = 'active'
            AND (s.expires_at IS NULL OR s.expires_at > now())
        )
      ) AS ok`;
    return rows[0]?.ok ?? false;
  },

  /** The member's score in their most recent earlier final competition, for "most improved". */
  async previousReturnOverDrawdown(
    tx: TenantTx,
    membershipId: string,
    beforeCompetitionId: string,
  ): Promise<number | null> {
    const rows = await tx.$queryRaw<Array<{ value: number | null }>>`
      SELECT (p.metrics ->> 'returnOverDrawdown')::float8 AS value
      FROM trading_competition_participants p
      JOIN trading_competitions c ON c.id = p.competition_id
      WHERE p.membership_id = ${membershipId}::uuid
        AND c.id <> ${beforeCompetitionId}::uuid
        AND c.status = 'final'
        AND p.metrics IS NOT NULL
      ORDER BY c.ends_at DESC
      LIMIT 1`;
    return rows[0]?.value ?? null;
  },
};
