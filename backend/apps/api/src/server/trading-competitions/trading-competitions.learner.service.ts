import { AtlasHttpError } from "@atlas/core/http/errors";
import type { TenantTx } from "@atlas/db";
import { certificateTemplateFor } from "./trading-competitions.awards";
import { wallTimeOf } from "./engine/market-clock";
import { dayOfSecond } from "./engine/market-replay";
import {
  REJECT_MESSAGES,
  closePosition,
  equityOf,
  modifyPosition,
  placeOrder,
  positionProfit,
  exitPriceFor,
  usedMargin,
  type EngineResult,
} from "./engine/trading-engine";
import {
  newStoredAccount,
  type CompetitionMarket,
  type StoredAccount,
} from "./trading-competitions.market";
import {
  tradingCompetitionsRepository as repository,
  type CompetitionRow,
  type ParticipantRow,
} from "./trading-competitions.repository";
import {
  bringUpToDate,
  computeResults,
  effectiveStatus,
  marketFor,
  nowMoment,
  persistAccount,
  quoteAt,
  resultsDue,
  rowSettings,
  targetSecond,
  teamStandings,
  withCurrentStatus,
} from "./trading-competitions.results";
import type {
  CompetitionSettings,
  ELIGIBILITY_VALUES,
  accountResponseSchema,
  accountSchema,
  joinCompetitionBodySchema,
  leaderboardResponseSchema,
  leaderboardRowSchema,
  learnerCompetitionDetailResponseSchema,
  learnerCompetitionListResponseSchema,
  learnerCompetitionSummarySchema,
  modifyPositionBodySchema,
  myReportResponseSchema,
  orderResultResponseSchema,
  placeOrderBodySchema,
  reflectionBodySchema,
  reflectionResponseSchema,
  competitionRecordsResponseSchema,
  teamStandingSchema,
  traderStatsResponseSchema,
} from "./trading-competitions.schemas";
import type { z } from "zod";

/**
 * The learner side of trading competitions: browse, join, trade on the
 * simulated gold market, follow the leaderboard, and read the personal
 * report. A learner only ever reads and changes their own entry.
 *
 * Accounts are brought up to date lazily: whenever the learner (or the
 * leaderboard) looks at an account, the market is replayed from where the
 * account was last saved, applying stops, targets and loss limits exactly as
 * if the account had been watched every second.
 */

type LearnerCtx = { tenantId: string; actorMembershipId: string; requestId: string };
type Eligibility = (typeof ELIGIBILITY_VALUES)[number];

/** Candles sent with the account: the last four hours of one-minute candles. */
const CHART_MINUTES = 240;
const RECENT_TRADES = 20;

function notFound(): AtlasHttpError {
  return new AtlasHttpError({
    code: "PERMISSION_DENIED",
    status: 404,
    message: "Competition not found.",
  });
}

function refused(message: string): AtlasHttpError {
  return new AtlasHttpError({ code: "VALIDATION_ERROR", status: 409, message });
}

/** Learners never see drafts or cancelled competitions. */
async function loadVisible(tx: TenantTx, id: string): Promise<CompetitionRow> {
  const row = await repository.findCompetition(tx, id);
  if (!row || row.status === "draft" || row.status === "cancelled") throw notFound();
  return withCurrentStatus(tx, row, new Date());
}

async function eligibilityOf(
  tx: TenantTx,
  row: CompetitionRow,
  settings: CompetitionSettings,
  membershipId: string,
  participants: number,
  joined: boolean,
  now: Date,
): Promise<Eligibility> {
  if (joined) return "joined";
  const status = effectiveStatus(row, now);
  if (status === "review" || status === "final" || status === "cancelled") return "ended";
  if (row.registration_opens_at && now < row.registration_opens_at) return "not_open_yet";
  if (row.registration_closes_at && now >= row.registration_closes_at) return "registration_closed";
  if (status === "live" && !settings.lateJoining) return "registration_closed";
  if (settings.maxParticipants !== null && participants >= settings.maxParticipants) return "full";
  if (settings.entryType === "included") {
    const included = await repository.hasIncludedAccess(
      tx,
      membershipId,
      settings.includedCourseIds,
      settings.includedPlanIds,
    );
    if (!included) return "needs_course_or_plan";
  }
  if (settings.entryType === "paid") {
    const pending = await repository.hasPendingEntryPayment(tx, membershipId, row.id);
    return pending ? "payment_pending" : "needs_purchase";
  }
  return "can_join";
}

/** "1 lot", "0.5 lots", "2 lots". */
function lotCount(lots: number): string {
  return lots === 1 ? "1 lot" : `${String(lots)} lots`;
}

function summaryOf(
  row: CompetitionRow,
  settings: CompetitionSettings,
  participants: number,
  eligibility: Eligibility,
  entry: Pick<ParticipantRow, "id" | "nickname" | "status" | "rank" | "team_key"> | null,
  podium: Array<{ place: number; name: string }> = [],
): z.output<typeof learnerCompetitionSummarySchema> {
  return {
    id: row.id,
    title: settings.title,
    summary: settings.summary,
    coverImageUrl: settings.coverImageUrl,
    status: row.status,
    entryType: settings.entryType,
    priceCents: settings.priceCents,
    currency: settings.currency,
    startsAt: row.starts_at.toISOString(),
    endsAt: row.ends_at.toISOString(),
    registrationOpensAt: row.registration_opens_at?.toISOString() ?? null,
    registrationClosesAt: row.registration_closes_at?.toISOString() ?? null,
    participants,
    eligibility,
    myEntry: entry
      ? {
          participantId: entry.id,
          nickname: entry.nickname,
          status: entry.status,
          rank: entry.rank,
          teamKey: settings.teams.enabled ? entry.team_key : null,
        }
      : null,
    podium,
  };
}

/* ------------------------------------------------------------------------ */
/* Rules quiz                                                               */
/* ------------------------------------------------------------------------ */

type QuizQuestion = { question: string; options: string[]; answer: number };

const ACTION_WORDS: Record<CompetitionSettings["rules"]["dailyLossAction"], string> = {
  pause_day: "Trading stops for the rest of that day",
  remove_from_ranking: "I keep trading but leave the ranking",
  disqualify: "I am disqualified",
};

/** Three questions built from this competition's own rules; the answers are checked on the server. */
export function buildRulesQuiz(settings: CompetitionSettings): QuizQuestion[] {
  const rules = settings.rules;
  const questions: QuizQuestion[] = [];
  const lots = rules.maxLotsPerTrade;
  questions.push({
    question: "What is the largest single trade you may open?",
    options: [
      lots === null ? "There is no limit per trade" : lotCount(lots),
      lots === null ? "1 lot" : lotCount(lots * 2),
      "As large as my balance allows",
    ],
    answer: 0,
  });
  questions.push({
    question: "Must every trade have a stop loss?",
    options: ["Yes", "No"],
    answer: rules.stopLossRequired ? 0 : 1,
  });
  const action = ACTION_WORDS[rules.dailyLossAction];
  questions.push({
    question:
      rules.dailyLossPercent === null
        ? "Is there a daily loss limit in this competition?"
        : `What happens if you lose ${String(rules.dailyLossPercent)}% of your equity in one day?`,
    options:
      rules.dailyLossPercent === null
        ? ["No, only the overall limits apply", "Yes, 5% a day"]
        : [
            action,
            ...Object.values(ACTION_WORDS).filter((word) => word !== action),
            "Nothing happens",
          ],
    answer: 0,
  });
  return questions;
}

/* ------------------------------------------------------------------------ */
/* Browsing and joining                                                     */
/* ------------------------------------------------------------------------ */

export async function listMyCompetitions(
  tx: TenantTx,
  ctx: LearnerCtx,
): Promise<z.output<typeof learnerCompetitionListResponseSchema>> {
  const now = new Date();
  const rows = await repository.listVisible(tx, ctx.actorMembershipId);
  // Podiums for finished competitions, fetched in one go.
  const podiums = new Map<string, Array<{ place: number; name: string }>>();
  const finals = rows.filter((listed) => listed.status === "final");
  const names = new Map(finals.map((listed) => [listed.id, rowSettings(listed).leaderboard.names]));
  for (const place of await repository.listPodiums(
    tx,
    finals.map((listed) => listed.id),
  )) {
    const list = podiums.get(place.competition_id) ?? [];
    list.push({
      place: place.place,
      name: shownName(place, names.get(place.competition_id) ?? "nickname"),
    });
    podiums.set(place.competition_id, list);
  }
  const items = [];
  for (const listed of rows) {
    const row = await withCurrentStatus(tx, listed, now);
    const settings = rowSettings(row);
    const entry = listed.my_participant_id
      ? await repository.findParticipantForMember(tx, row.id, ctx.actorMembershipId)
      : null;
    const eligibility = await eligibilityOf(
      tx,
      row,
      settings,
      ctx.actorMembershipId,
      listed.participants,
      entry !== null,
      now,
    );
    items.push(
      summaryOf(
        row,
        settings,
        listed.participants,
        eligibility,
        entry,
        row.status === "final" ? (podiums.get(row.id) ?? []) : [],
      ),
    );
  }
  return { data: { items } };
}

export async function getMyCompetition(
  tx: TenantTx,
  ctx: LearnerCtx,
  id: string,
): Promise<z.output<typeof learnerCompetitionDetailResponseSchema>> {
  const now = new Date();
  const row = await loadVisible(tx, id);
  const settings = rowSettings(row);
  const counts = await repository.counts(tx, id);
  const entry = await repository.findParticipantForMember(tx, id, ctx.actorMembershipId);
  const eligibility = await eligibilityOf(
    tx,
    row,
    settings,
    ctx.actorMembershipId,
    counts.participants,
    entry !== null,
    now,
  );
  const podium =
    row.status === "final"
      ? (await repository.listPodiums(tx, [row.id])).map((place) => ({
          place: place.place,
          name: shownName(place, settings.leaderboard.names),
        }))
      : [];
  return {
    data: {
      ...summaryOf(row, settings, counts.participants, eligibility, entry, podium),
      description: settings.description,
      marketHours: settings.marketHours,
      rules: settings.rules,
      qualification: settings.qualification,
      rankingMethod: settings.rankingMethod,
      tieBreak: settings.tieBreak,
      awards: settings.awards,
      learning: settings.learning,
      spread: settings.market.spread,
      minAge: settings.minAge,
      lateJoining: settings.lateJoining,
      reviewHours: settings.reviewHours,
      refundPolicy: settings.refundPolicy,
      teams: settings.teams.enabled ? await teamsDetail(tx, id, settings) : null,
      rulesQuiz: settings.learning.rulesQuiz
        ? buildRulesQuiz(settings).map(({ question, options }) => ({ question, options }))
        : null,
    },
  };
}

async function teamsDetail(
  tx: TenantTx,
  id: string,
  settings: CompetitionSettings,
): Promise<NonNullable<z.output<typeof learnerCompetitionDetailResponseSchema>["data"]["teams"]>> {
  const members = await repository.teamCounts(tx, id);
  return {
    learnersChoose: settings.teams.learnersChoose,
    ranking: settings.teams.ranking,
    minMembers: settings.teams.minMembers,
    podiumPlaces: settings.teams.podiumPlaces,
    list: settings.teams.list.map((team) => ({
      key: team.key,
      name: team.name,
      members: members.get(team.key) ?? 0,
    })),
  };
}

/**
 * The team a new entry goes into: the learner's choice when the academy lets
 * learners choose, and none otherwise (the academy places them later).
 */
export function entryTeam(
  settings: CompetitionSettings,
  wanted: string | null | undefined,
): string | null {
  if (!settings.teams.enabled || !settings.teams.learnersChoose) return null;
  if (!wanted || !settings.teams.list.some((team) => team.key === wanted)) {
    throw new AtlasHttpError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "Choose your team to join this competition.",
    });
  }
  return wanted;
}

const JOIN_REFUSALS: Partial<Record<Eligibility, string>> = {
  joined: "You have already joined this competition.",
  ended: "This competition has ended.",
  not_open_yet: "Registration has not opened yet.",
  registration_closed: "Registration for this competition has closed.",
  full: "This competition is full.",
  needs_course_or_plan: "This competition is included with a course or plan you don't have yet.",
  payment_pending: "Your payment for this competition is being confirmed.",
};

/**
 * Everything checked before a learner may enter: who they are, the quiz and
 * the nickname. For a paid competition `paying` is true: the learner is
 * about to pay rather than join, so "needs to be bought" is what we expect.
 */
export async function checkEntry(
  tx: TenantTx,
  membershipId: string,
  id: string,
  input: z.output<typeof joinCompetitionBodySchema>,
  paying: boolean,
): Promise<{
  row: CompetitionRow;
  settings: CompetitionSettings;
  quizPassed: boolean;
  teamKey: string | null;
}> {
  const now = new Date();
  const row = await repository.findCompetition(tx, id, true);
  if (!row || row.status === "draft" || row.status === "cancelled") throw notFound();
  const current = await withCurrentStatus(tx, row, now);
  const settings = rowSettings(current);
  const counts = await repository.counts(tx, id);
  const existing = await repository.findParticipantForMember(tx, id, membershipId);
  const eligibility = await eligibilityOf(
    tx,
    current,
    settings,
    membershipId,
    counts.participants,
    existing !== null,
    now,
  );
  const expected: Eligibility[] = paying ? ["needs_purchase", "payment_pending"] : ["can_join"];
  if (!expected.includes(eligibility)) {
    throw refused(
      JOIN_REFUSALS[eligibility] ??
        (eligibility === "needs_purchase"
          ? "This competition needs to be bought before you can join."
          : "This competition is free to join."),
    );
  }

  const teamKey = entryTeam(settings, input.teamKey);
  let quizPassed = false;
  if (settings.learning.rulesQuiz) {
    const quiz = buildRulesQuiz(settings);
    const answers = input.quizAnswers ?? [];
    const wrong = quiz.some((question, index) => answers[index] !== question.answer);
    if (wrong) {
      throw new AtlasHttpError({
        code: "VALIDATION_ERROR",
        status: 400,
        message: "Some quiz answers are not right. Read the rules again and try once more.",
      });
    }
    quizPassed = true;
  }
  if (await repository.nicknameTaken(tx, id, input.nickname)) {
    throw new AtlasHttpError({
      code: "VALIDATION_ERROR",
      status: 409,
      message: "Someone in this competition already uses that nickname. Choose another.",
    });
  }
  return { row: current, settings, quizPassed, teamKey };
}

/** Creates the entry with a fresh account at this moment of the market. */
export async function createEntry(
  tx: TenantTx,
  args: {
    tenantId: string;
    row: CompetitionRow;
    settings: CompetitionSettings;
    membershipId: string;
    nickname: string;
    quizPassed: boolean;
    entrySource: ParticipantRow["entry_source"];
    teamKey: string | null;
  },
): Promise<ParticipantRow> {
  const market = marketFor(args.row, args.settings);
  const moment = nowMoment(market, new Date());
  const second = moment.phase === "before_start" ? 0 : targetSecond(market, moment);
  const account = newStoredAccount(market.rules, second, dayOfSecond(market.windows, second));
  await repository.insertParticipant(tx, {
    tenantId: args.tenantId,
    competitionId: args.row.id,
    membershipId: args.membershipId,
    nickname: args.nickname,
    status: moment.phase === "before_start" ? "registered" : "active",
    entrySource: args.entrySource,
    quizPassed: args.quizPassed,
    account,
    teamKey: args.teamKey,
  });
  const participant = await repository.findParticipantForMember(tx, args.row.id, args.membershipId);
  if (!participant) throw notFound();
  return participant;
}

export async function joinCompetition(
  tx: TenantTx,
  ctx: LearnerCtx,
  id: string,
  input: z.output<typeof joinCompetitionBodySchema>,
): Promise<z.output<typeof accountResponseSchema>> {
  const { row, settings, quizPassed, teamKey } = await checkEntry(
    tx,
    ctx.actorMembershipId,
    id,
    input,
    false,
  );
  const participant = await createEntry(tx, {
    tenantId: ctx.tenantId,
    row,
    settings,
    membershipId: ctx.actorMembershipId,
    nickname: input.nickname,
    quizPassed,
    entrySource: settings.entryType === "included" ? "included" : "free",
    teamKey,
  });
  const market = marketFor(row, settings);
  return {
    data: accountView(participant, participant.account_state, market, settings, new Date()),
  };
}

/* ------------------------------------------------------------------------ */
/* Trading                                                                  */
/* ------------------------------------------------------------------------ */

function accountView(
  participant: ParticipantRow,
  stored: StoredAccount,
  market: CompetitionMarket,
  settings: CompetitionSettings,
  now: Date,
): z.output<typeof accountSchema> {
  const moment = nowMoment(market, now);
  const engine = stored.engine;
  const second = stored.lastSecond;
  const quote = quoteAt(market, second);
  const equity = equityOf(engine, quote);
  const margin = usedMargin(engine, market.rules);
  const showQuote = moment.phase !== "before_start";
  const candles = showQuote
    ? market.market.candlesUpTo(second, CHART_MINUTES).map((candle) => ({
        t: wallTimeOf(market.windows, candle.minute * 60) ?? now.getTime(),
        o: candle.open,
        h: candle.high,
        l: candle.low,
        c: candle.close,
      }))
    : [];
  return {
    participantId: participant.id,
    nickname: participant.nickname,
    status:
      participant.status === "disqualified" || participant.status === "withdrawn"
        ? participant.status
        : showQuote
          ? engine.status
          : "registered",
    day: engine.day,
    balance: engine.balance,
    equity,
    usedMargin: margin,
    freeMargin: equity - margin,
    startingBalance: engine.startingBalance,
    dayStartEquity: engine.dayStartEquity,
    maxDrawdownPercent: engine.maxDrawdownPercent,
    tradesToday: engine.tradesToday,
    positions: engine.positions.map((position) => ({
      id: position.id,
      side: position.side,
      lots: position.lots,
      entryPrice: position.entryPrice,
      stopLoss: position.stopLoss,
      takeProfit: position.takeProfit,
      openedAt: wallTimeOf(market.windows, position.openedAt),
      note: position.note,
      profit: positionProfit(position, exitPriceFor(position.side, quote)),
    })),
    recentTrades: engine.closedTrades
      .slice(-RECENT_TRADES)
      .reverse()
      .map((trade) => ({
        id: trade.id,
        side: trade.side,
        lots: trade.lots,
        entryPrice: trade.entryPrice,
        exitPrice: trade.exitPrice,
        openedAt: wallTimeOf(market.windows, trade.openedAt),
        closedAt: wallTimeOf(market.windows, trade.closedAt),
        profit: trade.profit,
        reason: trade.reason,
        note: trade.note,
      })),
    market: {
      phase: moment.phase,
      serverTime: now.getTime(),
      nextOpensAt: moment.nextOpensAt,
      closesAt: moment.closesAt,
      quote: showQuote ? quote : null,
      candles,
    },
    rules: settings.rules,
    spread: settings.market.spread,
  };
}

type Loaded = {
  row: CompetitionRow;
  settings: CompetitionSettings;
  market: CompetitionMarket;
  participant: ParticipantRow;
  stored: StoredAccount;
  started: boolean;
  open: boolean;
  now: Date;
};

/** The learner's entry, locked and brought up to this moment. */
async function loadMyAccount(
  tx: TenantTx,
  ctx: LearnerCtx,
  id: string,
  lock: boolean,
): Promise<Loaded> {
  const now = new Date();
  const row = await loadVisible(tx, id);
  const settings = rowSettings(row);
  const participant = await repository.findParticipantForMember(
    tx,
    id,
    ctx.actorMembershipId,
    lock,
  );
  if (!participant) throw refused("Join this competition first.");
  const market = marketFor(row, settings);
  const moment = nowMoment(market, now);
  const started = moment.phase !== "before_start";
  const stored = started
    ? bringUpToDate(
        participant.account_state,
        market,
        targetSecond(market, moment),
        moment.phase === "ended",
      )
    : participant.account_state;
  return {
    row,
    settings,
    market,
    participant,
    stored,
    started,
    open: moment.phase === "open",
    now,
  };
}

export async function getMyAccount(
  tx: TenantTx,
  ctx: LearnerCtx,
  id: string,
): Promise<z.output<typeof accountResponseSchema>> {
  const loaded = await loadMyAccount(tx, ctx, id, true);
  if (loaded.stored !== loaded.participant.account_state) {
    await persistAccount(
      tx,
      ctx.tenantId,
      loaded.row,
      loaded.participant,
      loaded.stored,
      loaded.market,
      loaded.started,
      false,
    );
  }
  return {
    data: accountView(
      loaded.participant,
      loaded.stored,
      loaded.market,
      loaded.settings,
      loaded.now,
    ),
  };
}

async function trade(
  tx: TenantTx,
  ctx: LearnerCtx,
  id: string,
  act: (loaded: Loaded) => EngineResult,
): Promise<z.output<typeof orderResultResponseSchema>> {
  const loaded = await loadMyAccount(tx, ctx, id, true);
  if (loaded.row.status !== "live")
    throw refused("Trading is open only while the competition is running.");
  if (loaded.participant.status === "disqualified")
    throw refused("This entry has been disqualified.");
  if (loaded.participant.status === "withdrawn") throw refused("You have left this competition.");
  const result = act(loaded);
  const stored: StoredAccount = { ...loaded.stored, engine: result.state };
  const saved = await persistAccount(
    tx,
    ctx.tenantId,
    loaded.row,
    loaded.participant,
    stored,
    loaded.market,
    loaded.started,
    result.ok,
  );
  if (!saved) throw refused("Your account changed at the same moment. Check it and try again.");
  return {
    data: {
      account: accountView(loaded.participant, stored, loaded.market, loaded.settings, loaded.now),
      rejection: result.ok ? null : { code: result.code, message: REJECT_MESSAGES[result.code] },
    },
  };
}

function momentOf(loaded: Loaded) {
  const second = loaded.stored.lastSecond;
  return { second, day: dayOfSecond(loaded.market.windows, second) };
}

function liveQuote(loaded: Loaded) {
  if (!loaded.open) return null;
  const { bid, ask } = quoteAt(loaded.market, loaded.stored.lastSecond);
  return { bid, ask };
}

export function placeMyOrder(
  tx: TenantTx,
  ctx: LearnerCtx,
  id: string,
  input: z.output<typeof placeOrderBodySchema>,
) {
  return trade(tx, ctx, id, (loaded) =>
    placeOrder(
      loaded.stored.engine,
      loaded.market.rules,
      input,
      liveQuote(loaded),
      momentOf(loaded),
    ),
  );
}

export function closeMyPosition(tx: TenantTx, ctx: LearnerCtx, id: string, positionId: string) {
  return trade(tx, ctx, id, (loaded) =>
    closePosition(loaded.stored.engine, positionId, liveQuote(loaded), momentOf(loaded)),
  );
}

export function modifyMyPosition(
  tx: TenantTx,
  ctx: LearnerCtx,
  id: string,
  positionId: string,
  input: z.output<typeof modifyPositionBodySchema>,
) {
  return trade(tx, ctx, id, (loaded) =>
    modifyPosition(
      loaded.stored.engine,
      loaded.market.rules,
      positionId,
      input,
      liveQuote(loaded),
      momentOf(loaded),
    ),
  );
}

/* ------------------------------------------------------------------------ */
/* Leaderboard and report                                                   */
/* ------------------------------------------------------------------------ */

function maskName(name: string): string {
  const letters = Array.from(new Intl.Segmenter().segment(name), (part) => part.segment);
  return `${letters[0] ?? "?"}${"*".repeat(Math.min(6, Math.max(2, letters.length - 1)))}`;
}

function shownName(
  participant: Pick<ParticipantRow, "nickname" | "display_name">,
  names: CompetitionSettings["leaderboard"]["names"],
): string {
  if (names === "real_name") return participant.display_name ?? participant.nickname;
  if (names === "masked") return maskName(participant.nickname);
  return participant.nickname;
}

type StoredMetrics = {
  returnPercent?: number;
  maxDrawdownPercent?: number;
  closedTrades?: number;
  winRate?: number | null;
  averageWin?: number | null;
  averageLoss?: number | null;
  averageHoldMinutes?: number | null;
  longestWinStreak?: number;
  longestLossStreak?: number;
  bestTrade?: number | null;
};

function rowOf(
  participant: ParticipantRow,
  settings: CompetitionSettings,
  membershipId: string,
): z.output<typeof leaderboardRowSchema> {
  const metrics = participant.metrics as StoredMetrics | null;
  return {
    rank: participant.rank,
    participantId: participant.id,
    name: shownName(participant, settings.leaderboard.names),
    isMe: participant.membership_id === membershipId,
    status: participant.status,
    qualified: participant.qualified ?? false,
    score: participant.score,
    returnPercent: metrics?.returnPercent ?? null,
    maxDrawdownPercent: metrics?.maxDrawdownPercent ?? null,
    trades: metrics?.closedTrades ?? null,
    winRate: metrics?.winRate ?? null,
    averageWin: metrics?.averageWin ?? null,
    averageLoss: metrics?.averageLoss ?? null,
    averageHoldMinutes: metrics?.averageHoldMinutes ?? null,
    longestWinStreak: metrics?.longestWinStreak ?? null,
    longestLossStreak: metrics?.longestLossStreak ?? null,
    bestTrade: metrics?.bestTrade ?? null,
    team: teamName(settings, participant.team_key),
  };
}

function teamName(settings: CompetitionSettings, key: string | null): string | null {
  if (!settings.teams.enabled || key === null) return null;
  return settings.teams.list.find((team) => team.key === key)?.name ?? null;
}

type TeamStandingView = z.output<typeof teamStandingSchema>;

/**
 * Team standings as learners see them. Discipline scores are shared once the
 * competition has ended, so a team ranked on discipline gets its place then.
 */
function teamRows(
  settings: CompetitionSettings,
  participants: ParticipantRow[],
  status: CompetitionRow["status"],
  membershipId: string,
): TeamStandingView[] {
  const ended = status === "review" || status === "final";
  const myTeam =
    participants.find((participant) => participant.membership_id === membershipId)?.team_key ??
    null;
  return teamStandings(
    settings,
    participants.map((participant) => ({
      participant,
      rank: participant.rank,
      score: participant.score,
      behaviour: participant.behaviour_report as { disciplineScore: number | null } | null,
    })),
  ).map((standing) => ({
    ...standing,
    place: ended || settings.teams.ranking === "average_score" ? standing.place : null,
    averageDiscipline: ended ? standing.averageDiscipline : null,
    isMine: myTeam !== null && standing.key === myTeam,
  }));
}

/** Refreshes the stored results when they are older than the competition's refresh interval. */
async function refreshIfDue(
  tx: TenantTx,
  ctx: LearnerCtx,
  row: CompetitionRow,
  settings: CompetitionSettings,
) {
  const now = new Date();
  if (!resultsDue(row, settings, now)) return;
  // One request refreshes; the others keep showing the stored results meanwhile.
  if (!(await repository.tryLockCompetition(tx, row.id))) return;
  const fresh = await repository.findCompetition(tx, row.id);
  if (fresh && resultsDue(fresh, settings, now)) await computeResults(tx, ctx.tenantId, fresh, now);
}

type ResultsView = "live" | "provisional" | "final" | "hidden";

/** What the leaderboard may show right now. */
function resultsView(status: CompetitionRow["status"], settings: CompetitionSettings): ResultsView {
  if (status === "final") return "final";
  if (status === "review") return "provisional";
  if (status === "live" && settings.leaderboard.visibleDuringCompetition) return "live";
  return "hidden";
}

/** The participants the leaderboard lists, in order: the one rule for the table and the stats. */
function listedParticipants(
  participants: ParticipantRow[],
  settings: CompetitionSettings,
): ParticipantRow[] {
  const listed = participants.filter(
    (participant) =>
      participant.rank !== null ||
      (settings.leaderboard.showRemoved && participant.qualified !== null),
  );
  return listed.slice(0, settings.leaderboard.placesShown ?? listed.length);
}

export async function getLeaderboard(
  tx: TenantTx,
  ctx: LearnerCtx,
  id: string,
): Promise<z.output<typeof leaderboardResponseSchema>> {
  const row = await loadVisible(tx, id);
  const settings = rowSettings(row);
  await refreshIfDue(tx, ctx, row, settings);
  const current = (await repository.findCompetition(tx, id)) ?? row;
  const status = effectiveStatus(current, new Date());
  const participants = await repository.listParticipants(tx, id);
  const mine = participants.find(
    (participant) => participant.membership_id === ctx.actorMembershipId,
  );
  const me = mine ? rowOf(mine, settings, ctx.actorMembershipId) : null;
  const results = resultsView(status, settings);

  const rows =
    results === "hidden"
      ? []
      : listedParticipants(participants, settings).map((participant) =>
          rowOf(participant, settings, ctx.actorMembershipId),
        );

  let podium: Array<{ place: number; name: string }> = [];
  if (status === "final") {
    const awards = await repository.listAwards(tx, id);
    const byId = new Map(participants.map((participant) => [participant.id, participant]));
    podium = awards
      .filter((award) => award.award_key === "podium" && award.place !== null)
      .flatMap((award) => {
        const participant = byId.get(award.participant_id);
        return participant
          ? [{ place: award.place ?? 0, name: shownName(participant, settings.leaderboard.names) }]
          : [];
      })
      .sort((a, b) => a.place - b.place);
  }

  return {
    data: {
      status,
      results,
      computedAt: current.results_computed_at?.toISOString() ?? null,
      rankingMethod: settings.rankingMethod,
      columns: settings.leaderboard.columns,
      rows,
      me,
      podium,
      teams:
        settings.teams.enabled && results !== "hidden"
          ? {
              ranking: settings.teams.ranking,
              minMembers: settings.teams.minMembers,
              podiumPlaces: settings.teams.podiumPlaces,
              rows: teamRows(settings, participants, status, ctx.actorMembershipId),
            }
          : null,
    },
  };
}

type StyleMetrics = StoredMetrics & {
  finalEquity?: number;
  profit?: number;
  tradingDays?: number;
  worstTrade?: number | null;
  buyShare?: number | null;
};

/**
 * One trader's figures, opened from their leaderboard row. Only traders the
 * leaderboard itself lists (or the learner's own entry) can be opened, with
 * the same name the leaderboard shows. Single trades and notes stay private.
 */
export async function getTraderStats(
  tx: TenantTx,
  ctx: LearnerCtx,
  id: string,
  participantId: string,
): Promise<z.output<typeof traderStatsResponseSchema>> {
  const row = await loadVisible(tx, id);
  const settings = rowSettings(row);
  await refreshIfDue(tx, ctx, row, settings);
  const current = (await repository.findCompetition(tx, id)) ?? row;
  const status = effectiveStatus(current, new Date());
  const participants = await repository.listParticipants(tx, id);
  const participant = participants.find((entry) => entry.id === participantId);
  const isMe = participant?.membership_id === ctx.actorMembershipId;
  const shown =
    participant !== undefined &&
    (isMe ||
      (resultsView(status, settings) !== "hidden" &&
        listedParticipants(participants, settings).some((entry) => entry.id === participantId)));
  if (!participant || !shown) {
    throw new AtlasHttpError({
      code: "PERMISSION_DENIED",
      status: 404,
      message: "These stats are not available.",
    });
  }

  const metrics = participant.metrics as StyleMetrics | null;
  const behaviour = participant.behaviour_report as { disciplineScore?: number | null } | null;
  const ended = status === "review" || status === "final";
  const awards =
    status === "final"
      ? (await repository.listAwards(tx, id))
          .filter((award) => award.participant_id === participant.id)
          .map((award) => ({
            key: award.award_key as z.output<
              typeof traderStatsResponseSchema
            >["data"]["awards"][number]["key"],
            place: award.place,
          }))
      : [];
  return {
    data: {
      participantId: participant.id,
      name: shownName(participant, settings.leaderboard.names),
      isMe,
      rank: participant.rank,
      status: participant.status,
      qualified: participant.qualified ?? false,
      startingBalance: settings.rules.startingBalance,
      equity: metrics?.finalEquity ?? null,
      profit: metrics?.profit ?? null,
      returnPercent: metrics?.returnPercent ?? null,
      maxDrawdownPercent: metrics?.maxDrawdownPercent ?? null,
      trades: metrics?.closedTrades ?? null,
      winRate: metrics?.winRate ?? null,
      tradingDays: metrics?.tradingDays ?? null,
      averageWin: metrics?.averageWin ?? null,
      averageLoss: metrics?.averageLoss ?? null,
      averageHoldMinutes: metrics?.averageHoldMinutes ?? null,
      longestWinStreak: metrics?.longestWinStreak ?? null,
      longestLossStreak: metrics?.longestLossStreak ?? null,
      bestTrade: metrics?.bestTrade ?? null,
      worstTrade: metrics?.worstTrade ?? null,
      buyShare: metrics?.buyShare ?? null,
      team: teamName(settings, participant.team_key),
      disciplineScore: ended ? (behaviour?.disciplineScore ?? null) : null,
      awards,
    },
  };
}

const SINGLE_RECORDS = [
  "discipline_score",
  "risk_adjusted",
  "smallest_drop",
  "win_streak",
] as const;
const COUNTED_RECORDS = [
  "podium_finishes",
  "rule_perfect_finishes",
  "competitions_finished",
] as const;

/**
 * The academy's notable records across confirmed competitions. Names follow
 * each competition's leaderboard setting, so a masked competition stays masked.
 */
export async function getRecords(
  tx: TenantTx,
  ctx: LearnerCtx,
): Promise<z.output<typeof competitionRecordsResponseSchema>> {
  const records: z.output<typeof competitionRecordsResponseSchema>["data"]["records"] = [];
  const add = (
    key: (typeof SINGLE_RECORDS)[number] | (typeof COUNTED_RECORDS)[number],
    found: Awaited<ReturnType<typeof repository.singleRecord>>,
  ) => {
    const holder = found.holder;
    if (!holder) return;
    records.push({
      key,
      value: holder.value,
      holder: shownName(holder, holder.names ?? "nickname"),
      isMe: holder.membership_id === ctx.actorMembershipId,
      competitionId: holder.competition_id,
      competitionTitle: holder.competition_title,
      achievedAt: holder.achieved_at.toISOString(),
      myBest: found.myBest,
    });
  };
  for (const key of SINGLE_RECORDS) {
    add(key, await repository.singleRecord(tx, key, ctx.actorMembershipId));
  }
  for (const key of COUNTED_RECORDS) {
    add(key, await repository.countedRecord(tx, key, ctx.actorMembershipId));
  }
  return {
    data: { records, competitionsCounted: await repository.countFinalCompetitions(tx) },
  };
}

export async function getMyReport(
  tx: TenantTx,
  ctx: LearnerCtx,
  id: string,
): Promise<z.output<typeof myReportResponseSchema>> {
  const row = await loadVisible(tx, id);
  const settings = rowSettings(row);
  if (row.status !== "review" && row.status !== "final") {
    throw refused("Your report is ready once the competition has ended.");
  }
  if (!settings.learning.personalReport) throw refused("This competition has no personal report.");
  await refreshIfDue(tx, ctx, row, settings);
  const participant = await repository.findParticipantForMember(tx, id, ctx.actorMembershipId);
  if (!participant) throw refused("You did not take part in this competition.");
  if (!participant.metrics || !participant.behaviour_report) {
    throw refused("Your report is being prepared. Try again in a few minutes.");
  }
  const awards = await repository.listAwards(tx, id);
  const reasons = Array.isArray(participant.qualification_reasons)
    ? participant.qualification_reasons.filter(
        (reason): reason is string => typeof reason === "string",
      )
    : [];
  return {
    data: {
      metrics: participant.metrics as z.output<typeof myReportResponseSchema>["data"]["metrics"],
      qualified: participant.qualified ?? false,
      qualificationReasons: reasons,
      rank: participant.rank,
      behaviour: participant.behaviour_report as z.output<
        typeof myReportResponseSchema
      >["data"]["behaviour"],
      awards: awards
        .filter((award) => award.participant_id === participant.id)
        .map((award) => ({
          key: award.award_key as z.output<
            typeof myReportResponseSchema
          >["data"]["awards"][number]["key"],
          place: award.place,
          // Confirmed, a design was picked, but the certificate could not be issued yet.
          certificatePending:
            row.status === "final" &&
            certificateTemplateFor(award.award_key, settings) !== null &&
            award.certificate_id === null,
        })),
      reflection: participant.reflection,
      team:
        settings.teams.enabled && participant.team_key !== null
          ? (teamRows(
              settings,
              await repository.listParticipants(tx, id),
              row.status,
              ctx.actorMembershipId,
            ).find((standing) => standing.key === participant.team_key) ?? null)
          : null,
      // Mentor feedback is shown once the results are confirmed, so drafts stay private.
      mentorReview:
        settings.learning.mentorReviews &&
        row.status === "final" &&
        (participant.judged_score !== null || participant.judged_note !== null)
          ? { score: participant.judged_score, feedback: participant.judged_note }
          : null,
    },
  };
}

/** The learner's written reflection, accepted until the results are confirmed. */
export async function saveMyReflection(
  tx: TenantTx,
  ctx: LearnerCtx,
  id: string,
  input: z.output<typeof reflectionBodySchema>,
): Promise<z.output<typeof reflectionResponseSchema>> {
  const row = await loadVisible(tx, id);
  if (row.status !== "live" && row.status !== "review") {
    throw refused("Reflections can be written while the competition runs or is in review.");
  }
  const participant = await repository.findParticipantForMember(tx, id, ctx.actorMembershipId);
  if (!participant) throw refused("Join this competition first.");
  await repository.saveReflection(tx, participant.id, input.reflection);
  return { data: { reflection: input.reflection } };
}
