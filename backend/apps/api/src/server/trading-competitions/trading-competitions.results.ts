import type { TenantTx } from "@atlas/db";
import { buildBehaviourReport, type BehaviourReport } from "./engine/behaviour-report";
import { momentAt, wallTimeOf, type MarketMoment } from "./engine/market-clock";
import { catchUp, dayOfSecond } from "./engine/market-replay";
import {
  checkQualification,
  computeMetrics,
  rankEntries,
  type AccountMetrics,
} from "./engine/ranking";
import { quoteFromMid } from "./engine/simulated-market";
import { rankTeams, type TeamStanding } from "./engine/team-ranking";
import { equityOf, finishAccount, type AccountState } from "./engine/trading-engine";
import {
  competitionMarket,
  trimEvents,
  type CompetitionMarket,
  type StoredAccount,
} from "./trading-competitions.market";
import {
  tradingCompetitionsRepository as repository,
  type CompetitionRow,
  type ParticipantRow,
  type TradeInsert,
} from "./trading-competitions.repository";
import {
  competitionSettingsSchema,
  type CompetitionSettings,
} from "./trading-competitions.schemas";

/**
 * Shared by the admin and learner services: reading a competition's settings,
 * its status at a moment in time, bringing accounts up to date with the
 * market, and working out results and awards.
 */

export function rowSettings(row: CompetitionRow): CompetitionSettings {
  return competitionSettingsSchema.parse({
    title: row.title,
    summary: row.summary,
    description: row.description,
    coverImageUrl: row.cover_image_url,
    entryType: row.entry_type,
    priceCents: row.price_cents,
    currency: row.currency,
    includedCourseIds: row.included_course_ids,
    includedPlanIds: row.included_plan_ids,
    minAge: row.min_age,
    maxParticipants: row.max_participants,
    registrationOpensAt: row.registration_opens_at?.toISOString() ?? null,
    registrationClosesAt: row.registration_closes_at?.toISOString() ?? null,
    startsAt: row.starts_at.toISOString(),
    endsAt: row.ends_at.toISOString(),
    lateJoining: row.late_joining,
    marketHours: row.market_hours,
    market: row.market,
    rules: row.rules,
    qualification: row.qualification,
    rankingMethod: row.ranking_method,
    tieBreak: row.tie_break,
    leaderboard: row.leaderboard,
    awards: row.awards,
    learning: row.learning,
    ...(row.teams ? { teams: row.teams } : {}),
    reviewHours: row.review_hours,
    refundPolicy: row.refund_policy,
  });
}

/** The status the clock says a competition is in (the stored one may lag behind). */
export function effectiveStatus(
  row: Pick<CompetitionRow, "status" | "starts_at" | "ends_at">,
  now: Date,
) {
  if (row.status === "draft" || row.status === "cancelled" || row.status === "final")
    return row.status;
  if (now < row.starts_at) return "scheduled" as const;
  if (now < row.ends_at) return "live" as const;
  return "review" as const;
}

/** Saves a time-driven status change and returns the row with it. */
export async function withCurrentStatus(
  tx: TenantTx,
  row: CompetitionRow,
  now: Date,
): Promise<CompetitionRow> {
  const status = effectiveStatus(row, now);
  if (status === row.status) return row;
  await repository.applyTimedStatus(tx, row.id, status);
  return { ...row, status };
}

export function marketFor(row: CompetitionRow, settings: CompetitionSettings): CompetitionMarket {
  return competitionMarket({
    id: row.id,
    updatedAt: row.updated_at,
    seed: row.market_seed,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    settings,
  });
}

export function quoteAt(market: CompetitionMarket, second: number) {
  const mid = market.market.midAt(second);
  return { ...quoteFromMid(mid, market.rules.spread), mid };
}

/** The market second everything should be brought up to at this moment. */
export function targetSecond(market: CompetitionMarket, moment: MarketMoment): number {
  return moment.phase === "ended"
    ? market.totalSeconds
    : Math.min(moment.second, market.totalSeconds);
}

export function nowMoment(market: CompetitionMarket, now: Date): MarketMoment {
  return momentAt(market.windows, now.getTime());
}

/** Brings an account up to `target`, and applies the end of the competition once it has ended. */
export function bringUpToDate(
  stored: StoredAccount,
  market: CompetitionMarket,
  target: number,
  ended: boolean,
): StoredAccount {
  let engine: AccountState = stored.engine;
  let lastSecond = stored.lastSecond;
  if (target > lastSecond) {
    engine = catchUp(engine, market, lastSecond, target);
    lastSecond = target;
  }
  let finished = stored.finished;
  if (ended && !finished) {
    const end = market.totalSeconds;
    engine = finishAccount(engine, quoteAt(market, end), {
      second: end,
      day: dayOfSecond(market.windows, end),
    });
    lastSecond = end;
    finished = true;
  }
  return {
    engine: trimEvents(engine),
    lastSecond,
    finished,
    recordedTrades: stored.recordedTrades,
  };
}

export function participantStatusFor(
  current: ParticipantRow["status"],
  engine: AccountState,
  started: boolean,
): ParticipantRow["status"] {
  if (current === "disqualified" || current === "withdrawn") return current;
  if (!started) return "registered";
  return engine.status;
}

/** Closed trades not yet in the trades table, with wall-clock times. */
export function newTrades(
  stored: StoredAccount,
  market: CompetitionMarket,
  fallback: Date,
): TradeInsert[] {
  return stored.engine.closedTrades.slice(stored.recordedTrades).map((trade) => ({
    positionRef: trade.id,
    side: trade.side,
    lots: trade.lots,
    entryPrice: trade.entryPrice,
    exitPrice: trade.exitPrice,
    stopLoss: trade.stopLoss,
    takeProfit: trade.takeProfit,
    openedSecond: trade.openedAt,
    closedSecond: trade.closedAt,
    openedDay: trade.openedDay,
    closedDay: trade.closedDay,
    openedAt: new Date(wallTimeOf(market.windows, trade.openedAt) ?? fallback.getTime()),
    closedAt: new Date(wallTimeOf(market.windows, trade.closedAt) ?? fallback.getTime()),
    profit: trade.profit,
    closeReason: trade.reason,
    note: trade.note,
  }));
}

/**
 * Saves an account that was brought up to date, and records its new closed
 * trades. Returns false when someone else changed the account meanwhile.
 */
export async function persistAccount(
  tx: TenantTx,
  tenantId: string,
  row: CompetitionRow,
  participant: ParticipantRow,
  stored: StoredAccount,
  market: CompetitionMarket,
  started: boolean,
  traded: boolean,
): Promise<boolean> {
  const trades = newTrades(stored, market, new Date());
  const next: StoredAccount = { ...stored, recordedTrades: stored.engine.closedTrades.length };
  const saved = await repository.saveAccount(
    tx,
    participant.id,
    participant.state_version,
    next,
    participantStatusFor(participant.status, next.engine, started),
    traded,
  );
  if (saved && trades.length > 0) {
    await repository.insertTrades(tx, tenantId, row.id, participant.id, trades);
  }
  return saved;
}

export type ComputedEntry = {
  participant: ParticipantRow;
  stored: StoredAccount;
  metrics: AccountMetrics;
  qualified: boolean;
  reasons: string[];
  behaviour: BehaviourReport;
  rank: number | null;
  score: number | null;
};

/**
 * Works out everyone's results at this moment: brings every account up to
 * date, then figures, qualification, behaviour reports and ranks, and saves
 * them. Runs when the leaderboard is due a refresh, and when the admin
 * recomputes or finalises.
 */
export async function computeResults(
  tx: TenantTx,
  tenantId: string,
  row: CompetitionRow,
  now: Date,
): Promise<ComputedEntry[]> {
  const settings = rowSettings(row);
  const market = marketFor(row, settings);
  const moment = nowMoment(market, now);
  const target = targetSecond(market, moment);
  const ended = moment.phase === "ended";
  const started = moment.phase !== "before_start";
  const participants = await repository.listParticipants(tx, row.id);
  // Only market moves that have already started can say anything about behaviour.
  const timeline = market.market.timeline().filter((segment) => segment.startMinute * 60 <= target);

  const computed = participants.map((participant) => {
    const stored = bringUpToDate(participant.account_state, market, target, ended);
    const equity = equityOf(stored.engine, quoteAt(market, stored.lastSecond));
    const metrics = computeMetrics(stored.engine, equity, market.rules, settings.qualification);
    const qualification = checkQualification(stored.engine, metrics, settings.qualification);
    const disqualified = participant.status === "disqualified";
    return {
      participant,
      stored,
      metrics,
      qualified: qualification.qualified && !disqualified,
      reasons: disqualified
        ? [participant.disqualified_reason ?? "Disqualified by the academy."]
        : qualification.reasons,
      behaviour: buildBehaviourReport(stored.engine, timeline),
      rank: null as number | null,
      score: null as number | null,
    };
  });

  const ranked = rankEntries(
    computed.map((entry) => ({
      participantId: entry.participant.id,
      metrics: entry.metrics,
      qualified: entry.qualified,
      reachedAt: entry.stored.engine.closedTrades.at(-1)?.closedAt ?? 0,
      judgedScore: entry.participant.judged_score,
    })),
    settings.rankingMethod,
    settings.tieBreak,
  );
  const byId = new Map(ranked.map((entry) => [entry.participantId, entry]));
  for (const entry of computed) {
    const result = byId.get(entry.participant.id);
    entry.rank = result?.rank ?? null;
    entry.score = result && Number.isFinite(result.score) ? result.score : null;
    // A clash means the learner just traded; their next refresh picks it up.
    await persistAccount(
      tx,
      tenantId,
      row,
      entry.participant,
      entry.stored,
      market,
      started,
      false,
    );
    await repository.saveResults(tx, entry.participant.id, {
      metrics: entry.metrics,
      qualified: entry.qualified,
      reasons: entry.reasons,
      rank: entry.rank,
      score: entry.score,
      behaviour: entry.behaviour,
    });
  }
  await repository.setResultsComputed(tx, row.id);
  return computed.sort(
    (a, b) => (a.rank ?? Number.MAX_SAFE_INTEGER) - (b.rank ?? Number.MAX_SAFE_INTEGER),
  );
}

/** Is the stored leaderboard older than the competition's refresh interval? */
export function resultsDue(row: CompetitionRow, settings: CompetitionSettings, now: Date): boolean {
  const status = effectiveStatus(row, now);
  if (status !== "live" && status !== "review") return false;
  if (!row.results_computed_at) return true;
  if (status === "review" && row.results_computed_at < row.ends_at) return true;
  return (
    now.getTime() - row.results_computed_at.getTime() >= settings.leaderboard.refreshSeconds * 1000
  );
}

/** The awards the admin switched on, from final results. */
export async function decideAwards(
  tx: TenantTx,
  row: CompetitionRow,
  settings: CompetitionSettings,
  entries: ComputedEntry[],
): Promise<Array<{ participantId: string; key: string; place: number | null }>> {
  const awards: Array<{ participantId: string; key: string; place: number | null }> = [];
  const qualified = entries.filter((entry) => entry.qualified && entry.rank !== null);
  for (const entry of qualified) {
    const rank = entry.rank ?? 0;
    if (rank <= settings.awards.podiumPlaces) {
      awards.push({ participantId: entry.participant.id, key: "podium", place: rank });
    } else if (
      settings.awards.meritThroughPlace !== null &&
      rank <= settings.awards.meritThroughPlace
    ) {
      awards.push({ participantId: entry.participant.id, key: "merit", place: rank });
    }
  }
  const best = (
    pick: (entry: ComputedEntry) => number | null,
    pool: ComputedEntry[],
    lowest = false,
  ) => {
    let winner: ComputedEntry | null = null;
    let winning: number | null = null;
    for (const entry of pool) {
      const value = pick(entry);
      if (value === null) continue;
      if (winning === null || (lowest ? value < winning : value > winning)) {
        winner = entry;
        winning = value;
      }
    }
    return winner;
  };
  const single = (key: string, winner: ComputedEntry | null) => {
    if (winner) awards.push({ participantId: winner.participant.id, key, place: null });
  };
  if (settings.awards.bestRiskManager) {
    single(
      "best_risk_manager",
      best(
        (entry) => entry.metrics.maxDrawdownPercent,
        qualified.filter((entry) => entry.metrics.profit > 0),
        true,
      ),
    );
  }
  if (settings.awards.mostConsistent) {
    single(
      "most_consistent",
      // Profit spread over at least two days: one good day is not consistency.
      best(
        (entry) => entry.metrics.consistencyScore,
        qualified.filter((entry) => entry.metrics.consistencyScore > 0),
      ),
    );
  }
  if (settings.awards.bestJournal && settings.learning.mentorReviews) {
    single(
      "best_journal",
      best(
        (entry) => entry.participant.judged_score,
        entries.filter((entry) => entry.participant.status !== "disqualified"),
      ),
    );
  }
  if (settings.awards.mostImproved) {
    let winner: ComputedEntry | null = null;
    let gain = 0;
    for (const entry of qualified) {
      const before = await repository.previousReturnOverDrawdown(
        tx,
        entry.participant.membership_id,
        row.id,
      );
      if (before === null) continue;
      const change = entry.metrics.returnOverDrawdown - before;
      if (change > gain) {
        gain = change;
        winner = entry;
      }
    }
    single("most_improved", winner);
  }
  if (settings.awards.rulePerfect) {
    for (const entry of qualified) {
      if (entry.metrics.ruleBreaks === 0)
        awards.push({ participantId: entry.participant.id, key: "rule_perfect", place: null });
    }
  }
  if (settings.awards.participation) {
    for (const entry of qualified) {
      if (settings.learning.reflectionRequired && !entry.participant.reflection) continue;
      awards.push({ participantId: entry.participant.id, key: "participation", place: null });
    }
  }
  if (settings.teams.enabled) {
    // Every member of a placed team shares its place, except anyone disqualified or withdrawn.
    const standings = teamStandings(settings, entries);
    for (const standing of standings) {
      if (standing.place === null || standing.place > settings.teams.podiumPlaces) continue;
      for (const entry of entries) {
        if (entry.participant.team_key !== standing.key) continue;
        if (entry.participant.status === "disqualified" || entry.participant.status === "withdrawn")
          continue;
        awards.push({
          participantId: entry.participant.id,
          key: "team_podium",
          place: standing.place,
        });
      }
    }
  }
  return awards;
}

/** Team standings from everyone's results, for a team competition. */
export function teamStandings(
  settings: CompetitionSettings,
  entries: ReadonlyArray<{
    participant: Pick<ParticipantRow, "team_key" | "status">;
    rank: number | null;
    score: number | null;
    behaviour: { disciplineScore: number | null } | null;
  }>,
): TeamStanding[] {
  return rankTeams(
    settings.teams.list,
    entries
      .filter((entry) => entry.participant.status !== "withdrawn")
      .map((entry) => ({
        teamKey: entry.participant.team_key,
        ranked: entry.rank !== null,
        score: entry.score,
        disciplineScore: entry.behaviour?.disciplineScore ?? null,
      })),
    settings.teams.ranking,
    settings.teams.minMembers,
  );
}
