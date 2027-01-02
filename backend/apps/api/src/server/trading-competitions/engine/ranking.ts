/**
 * Results for trading competitions: each account's figures, whether it
 * qualifies for the ranking, and the leaderboard order for the ranking method
 * the admin picked.
 *
 * The recommended method is the risk-adjusted score. Ranking by raw profit
 * rewards the biggest gamble; dividing profit by the worst drop, and adding
 * consistency and rule-following, rewards traders who manage risk.
 */

import type { AccountState, CompetitionRules } from "./trading-engine";

export const RANKING_METHODS = [
  "risk_adjusted",
  "return_over_drawdown",
  "return_percent",
  "profit",
  "final_equity",
  "closed_profit",
  "sharpe",
  "sortino",
  "judged",
] as const;

export type RankingMethod = (typeof RANKING_METHODS)[number];

export const TIE_BREAKS = ["smaller_drawdown", "reached_first", "shared_place"] as const;
export type TieBreak = (typeof TIE_BREAKS)[number];

export type QualificationRules = {
  minTradingDays: number | null;
  minClosedTrades: number | null;
  /** Must finish at or above the starting balance to be ranked. */
  finishAboveStart: boolean;
  /** The best single day may be at most this share (%) of total profit. */
  consistencyCapPercent: number | null;
  /** Only the first N closed trades count. */
  countedTradesLimit: number | null;
  /** The smallest drawdown (%) used when dividing by the worst drop. */
  minimumDrawdownPercent: number;
};

export const DEFAULT_QUALIFICATION: QualificationRules = {
  minTradingDays: 5,
  minClosedTrades: 10,
  finishAboveStart: false,
  consistencyCapPercent: 40,
  countedTradesLimit: null,
  minimumDrawdownPercent: 1,
};

export type AccountMetrics = {
  finalEquity: number;
  profit: number;
  returnPercent: number;
  closedProfit: number;
  maxDrawdownPercent: number;
  returnOverDrawdown: number;
  closedTrades: number;
  countedTrades: number;
  winRate: number | null;
  tradingDays: number;
  /** Best day's profit as a share (%) of total profit; null when there is no profit. */
  bestDayShare: number | null;
  /** 0 to 100: how evenly profit was spread across days. */
  consistencyScore: number;
  sharpe: number | null;
  sortino: number | null;
  ruleBreaks: number;
  /** 0 to 100: 100 with no rule breaks. */
  ruleScore: number;
  /** Trading style, from every closed trade. Null when there is nothing to average. */
  averageWin: number | null;
  /** The average losing trade, as a negative amount. */
  averageLoss: number | null;
  /** Average time a trade stayed open, in market minutes. */
  averageHoldMinutes: number | null;
  longestWinStreak: number;
  longestLossStreak: number;
  bestTrade: number | null;
  worstTrade: number | null;
  /** Share (%) of trades that were buys. */
  buyShare: number | null;
};

/** The trading-style figures, from closed trades in the order they closed. */
export function tradeStyle(
  trades: ReadonlyArray<{ profit: number; openedAt: number; closedAt: number; side: string }>,
): Pick<
  AccountMetrics,
  | "averageWin"
  | "averageLoss"
  | "averageHoldMinutes"
  | "longestWinStreak"
  | "longestLossStreak"
  | "bestTrade"
  | "worstTrade"
  | "buyShare"
> {
  const wins = trades.filter((trade) => trade.profit > 0).map((trade) => trade.profit);
  const losses = trades.filter((trade) => trade.profit < 0).map((trade) => trade.profit);
  let winRun = 0;
  let lossRun = 0;
  let longestWinStreak = 0;
  let longestLossStreak = 0;
  for (const trade of trades) {
    // A trade that broke even ends both runs.
    winRun = trade.profit > 0 ? winRun + 1 : 0;
    lossRun = trade.profit < 0 ? lossRun + 1 : 0;
    longestWinStreak = Math.max(longestWinStreak, winRun);
    longestLossStreak = Math.max(longestLossStreak, lossRun);
  }
  const profits = trades.map((trade) => trade.profit);
  return {
    averageWin: wins.length === 0 ? null : round(mean(wins)),
    averageLoss: losses.length === 0 ? null : round(mean(losses)),
    averageHoldMinutes:
      trades.length === 0
        ? null
        : round(mean(trades.map((trade) => (trade.closedAt - trade.openedAt) / 60)), 1),
    longestWinStreak,
    longestLossStreak,
    bestTrade: profits.length === 0 ? null : round(Math.max(...profits)),
    worstTrade: profits.length === 0 ? null : round(Math.min(...profits)),
    buyShare:
      trades.length === 0
        ? null
        : round((trades.filter((trade) => trade.side === "buy").length / trades.length) * 100, 1),
  };
}

function round(value: number, places = 2): number {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

function mean(values: number[]): number {
  return values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length;
}

function standardDeviation(values: number[]): number {
  if (values.length < 2) return 0;
  const average = mean(values);
  return Math.sqrt(
    values.reduce((sum, value) => sum + (value - average) ** 2, 0) / (values.length - 1),
  );
}

/** Figures for one finished (or in-progress) account, at its current equity. */
export function computeMetrics(
  state: AccountState,
  equity: number,
  rules: Pick<CompetitionRules, "minHoldSeconds">,
  qualification: QualificationRules,
): AccountMetrics {
  const start = state.startingBalance;
  const profit = equity - start;
  const returnPercent = start > 0 ? (profit / start) * 100 : 0;
  const held = state.closedTrades.filter(
    (trade) =>
      rules.minHoldSeconds === null || trade.closedAt - trade.openedAt >= rules.minHoldSeconds,
  );
  const counted =
    qualification.countedTradesLimit === null
      ? held
      : held.slice(0, qualification.countedTradesLimit);
  const wins = counted.filter((trade) => trade.profit > 0).length;
  const tradingDays = new Set(state.closedTrades.map((trade) => trade.openedDay)).size;

  // Daily results, including the day in progress.
  const days = [...state.days];
  if (!days.some((day) => day.day === state.day)) {
    days.push({ day: state.day, startEquity: state.dayStartEquity, endEquity: equity });
  }
  const dailyProfit = days.map((day) => day.endEquity - day.startEquity);
  const dailyReturns = days.map((day) =>
    day.startEquity > 0 ? (day.endEquity - day.startEquity) / day.startEquity : 0,
  );
  const bestDay = Math.max(0, ...dailyProfit);
  const bestDayShare = profit > 0 ? Math.min(100, (bestDay / profit) * 100) : null;
  const consistencyScore = bestDayShare === null ? 0 : round(Math.max(0, 100 - bestDayShare));

  const deviation = standardDeviation(dailyReturns);
  const downside = dailyReturns.filter((value) => value < 0);
  const downsideDeviation =
    downside.length === 0
      ? 0
      : Math.sqrt(downside.reduce((sum, value) => sum + value ** 2, 0) / dailyReturns.length);
  const average = mean(dailyReturns);
  const sharpe = dailyReturns.length >= 2 && deviation > 0 ? round(average / deviation, 3) : null;
  const sortino =
    dailyReturns.length >= 2 && downsideDeviation > 0
      ? round(average / downsideDeviation, 3)
      : null;

  const drawdown = Math.max(state.maxDrawdownPercent, qualification.minimumDrawdownPercent);
  return {
    finalEquity: round(equity),
    profit: round(profit),
    returnPercent: round(returnPercent, 3),
    closedProfit: round(counted.reduce((sum, trade) => sum + trade.profit, 0)),
    maxDrawdownPercent: round(state.maxDrawdownPercent, 3),
    returnOverDrawdown: round(returnPercent / drawdown, 3),
    closedTrades: state.closedTrades.length,
    countedTrades: counted.length,
    winRate: counted.length === 0 ? null : round((wins / counted.length) * 100, 1),
    tradingDays,
    bestDayShare: bestDayShare === null ? null : round(bestDayShare, 1),
    consistencyScore,
    sharpe,
    sortino,
    ruleBreaks: state.ruleBreaks.length,
    ruleScore: Math.max(0, 100 - state.ruleBreaks.length * 25),
    ...tradeStyle(state.closedTrades),
  };
}

export type QualificationResult = { qualified: boolean; reasons: string[] };

export function checkQualification(
  state: AccountState,
  metrics: AccountMetrics,
  qualification: QualificationRules,
): QualificationResult {
  const reasons: string[] = [];
  if (state.status === "disqualified") reasons.push("Disqualified.");
  if (state.status === "removed_from_ranking") reasons.push("Reached the overall loss limit.");
  if (qualification.minTradingDays !== null && metrics.tradingDays < qualification.minTradingDays) {
    reasons.push(
      `Needs ${qualification.minTradingDays} trading days (has ${metrics.tradingDays}).`,
    );
  }
  if (
    qualification.minClosedTrades !== null &&
    metrics.countedTrades < qualification.minClosedTrades
  ) {
    reasons.push(
      `Needs ${qualification.minClosedTrades} closed trades (has ${metrics.countedTrades}).`,
    );
  }
  if (qualification.finishAboveStart && metrics.profit < 0) {
    reasons.push("Must finish at or above the starting balance.");
  }
  if (
    qualification.consistencyCapPercent !== null &&
    metrics.bestDayShare !== null &&
    metrics.bestDayShare > qualification.consistencyCapPercent
  ) {
    reasons.push(
      `The best day made ${metrics.bestDayShare}% of the profit (the limit is ${qualification.consistencyCapPercent}%).`,
    );
  }
  return { qualified: reasons.length === 0, reasons };
}

/* ------------------------------------------------------------------------ */
/* Leaderboard                                                              */
/* ------------------------------------------------------------------------ */

export type RankingEntry = {
  participantId: string;
  metrics: AccountMetrics;
  qualified: boolean;
  /** Market second the participant first reached their final score (for "reached first"). */
  reachedAt: number;
  /** Mentor score 0 to 100, for the judged method. */
  judgedScore: number | null;
};

export type RankedEntry = RankingEntry & { rank: number | null; score: number };

/** Share of entries with a lower value, 0 to 100 (ties count half). */
function percentiles(values: number[]): number[] {
  if (values.length <= 1) return values.map(() => 100);
  return values.map((value) => {
    let below = 0;
    let equal = 0;
    for (const other of values) {
      if (other < value) below += 1;
      else if (other === value) equal += 1;
    }
    return ((below + (equal - 1) / 2) / (values.length - 1)) * 100;
  });
}

function scoresFor(method: RankingMethod, entries: RankingEntry[]): number[] {
  const pick = (read: (metrics: AccountMetrics) => number | null) =>
    entries.map((entry) => read(entry.metrics) ?? Number.NEGATIVE_INFINITY);
  switch (method) {
    case "risk_adjusted": {
      const core = percentiles(entries.map((entry) => entry.metrics.returnOverDrawdown));
      return entries.map((entry, index) =>
        round(
          0.6 * (core[index] ?? 0) +
            0.2 * entry.metrics.consistencyScore +
            0.2 * entry.metrics.ruleScore,
          3,
        ),
      );
    }
    case "return_over_drawdown":
      return pick((metrics) => metrics.returnOverDrawdown);
    case "return_percent":
      return pick((metrics) => metrics.returnPercent);
    case "profit":
      return pick((metrics) => metrics.profit);
    case "final_equity":
      return pick((metrics) => metrics.finalEquity);
    case "closed_profit":
      return pick((metrics) => metrics.closedProfit);
    case "sharpe":
      return pick((metrics) => metrics.sharpe);
    case "sortino":
      return pick((metrics) => metrics.sortino);
    case "judged":
      return entries.map((entry) => entry.judgedScore ?? Number.NEGATIVE_INFINITY);
  }
}

/**
 * Orders the leaderboard. Qualified entries are ranked; the rest follow,
 * ordered by the same score but without a rank.
 */
export function rankEntries(
  entries: RankingEntry[],
  method: RankingMethod,
  tieBreak: TieBreak,
): RankedEntry[] {
  const qualified = entries.filter((entry) => entry.qualified);
  const others = entries.filter((entry) => !entry.qualified);
  const order = (group: RankingEntry[]) => {
    const scores = scoresFor(method, group);
    return group
      .map((entry, index) => ({
        ...entry,
        score: scores[index] ?? Number.NEGATIVE_INFINITY,
        rank: null as number | null,
      }))
      .sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        if (tieBreak === "smaller_drawdown")
          return a.metrics.maxDrawdownPercent - b.metrics.maxDrawdownPercent;
        if (tieBreak === "reached_first") return a.reachedAt - b.reachedAt;
        return a.participantId.localeCompare(b.participantId);
      });
  };
  const ranked = order(qualified);
  ranked.forEach((entry, index) => {
    const previous = ranked[index - 1];
    const tied =
      previous !== undefined &&
      previous.score === entry.score &&
      (tieBreak === "shared_place" ||
        (tieBreak === "smaller_drawdown" &&
          previous.metrics.maxDrawdownPercent === entry.metrics.maxDrawdownPercent));
    entry.rank = tied ? previous.rank : index + 1;
  });
  return [...ranked, ...order(others)];
}
