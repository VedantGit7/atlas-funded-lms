/**
 * The behaviour report: how a participant traded, not only how much they made.
 *
 * Competitions are a test of trading behaviour, so every participant gets a
 * report of the habits their trades show, and mentors get one per learner.
 * Each finding is "good", "watch" or "concern", or "not_enough_data" when
 * there are too few trades to say. The findings add up to a discipline score.
 */

import type { ScenarioKind } from "./simulated-market";
import { riskAtStop, type AccountState, type ClosedTrade } from "./trading-engine";

export type BehaviourLevel = "good" | "watch" | "concern" | "not_enough_data";

export type BehaviourKey =
  | "revenge_trading"
  | "overtrading"
  | "holding_losers"
  | "moving_stops"
  | "risk_consistency"
  | "rule_discipline"
  | "shock_reaction";

export type BehaviourFinding = {
  key: BehaviourKey;
  level: BehaviourLevel;
  /** One plain sentence about what the trades show. */
  summary: string;
  /** The figures behind the finding. */
  figures: Record<string, number | null>;
};

export type BehaviourReport = {
  findings: BehaviourFinding[];
  /** 0 to 100; null when no finding had enough data. */
  disciplineScore: number | null;
};

/** Scenario blocks from the market, in market minutes. */
export type MarketTimeline = Array<{ kind: ScenarioKind; startMinute: number; endMinute: number }>;

const SHOCK_KINDS: ReadonlySet<ScenarioKind> = new Set(["crash", "spike", "gap_up", "gap_down"]);
const REVENGE_WINDOW_SECONDS = 10 * 60;
const QUICK_TRADE_SECONDS = 2 * 60;
const SHOCK_WINDOW_SECONDS = 15 * 60;

function round(value: number, places = 2): number {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

function holdSeconds(trade: ClosedTrade): number {
  return Math.max(0, trade.closedAt - trade.openedAt);
}

function average(values: number[]): number {
  return values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length;
}

function revengeTrading(trades: ClosedTrade[]): BehaviourFinding {
  const byOpen = [...trades].sort((a, b) => a.openedAt - b.openedAt);
  const losses = trades.filter((trade) => trade.profit < 0);
  let revenge = 0;
  for (const loss of losses) {
    const next = byOpen.find(
      (trade) =>
        trade.openedAt >= loss.closedAt && trade.openedAt - loss.closedAt <= REVENGE_WINDOW_SECONDS,
    );
    if (next && next.lots > loss.lots) revenge += 1;
  }
  const figures = { losingTrades: losses.length, biggerTradesAfterLoss: revenge };
  if (losses.length < 3) {
    return {
      key: "revenge_trading",
      level: "not_enough_data",
      summary: "Too few losing trades to judge.",
      figures,
    };
  }
  const share = revenge / losses.length;
  const level = revenge === 0 ? "good" : share <= 0.25 ? "watch" : "concern";
  const summary =
    revenge === 0
      ? "No bigger trades were opened straight after a loss."
      : `A bigger trade followed a loss within 10 minutes ${revenge} time${revenge === 1 ? "" : "s"} out of ${losses.length} losses.`;
  return { key: "revenge_trading", level, summary, figures };
}

function overtrading(trades: ClosedTrade[]): BehaviourFinding {
  const days = new Set(trades.map((trade) => trade.openedDay)).size;
  const perDay = days === 0 ? 0 : trades.length / days;
  const quick = trades.filter((trade) => holdSeconds(trade) < QUICK_TRADE_SECONDS).length;
  const withoutNote = trades.filter((trade) => !trade.note).length;
  const quickShare = trades.length === 0 ? 0 : quick / trades.length;
  const figures = {
    tradesPerDay: round(perDay, 1),
    quickTradesPercent: round(quickShare * 100, 1),
    tradesWithoutReasonPercent:
      trades.length === 0 ? null : round((withoutNote / trades.length) * 100, 1),
  };
  if (trades.length < 5) {
    return {
      key: "overtrading",
      level: "not_enough_data",
      summary: "Too few trades to judge.",
      figures,
    };
  }
  const level =
    perDay > 15 || quickShare > 0.5
      ? "concern"
      : perDay > 8 || quickShare > 0.25
        ? "watch"
        : "good";
  const summary =
    level === "good"
      ? `A steady ${String(figures.tradesPerDay)} trades a day, with few very short trades.`
      : `${String(figures.tradesPerDay)} trades a day, and ${String(figures.quickTradesPercent)}% closed within 2 minutes.`;
  return { key: "overtrading", level, summary, figures };
}

function holdingLosers(trades: ClosedTrade[]): BehaviourFinding {
  const wins = trades.filter((trade) => trade.profit > 0);
  const losses = trades.filter((trade) => trade.profit < 0);
  const winHold = average(wins.map(holdSeconds));
  const lossHold = average(losses.map(holdSeconds));
  const ratio = winHold > 0 ? lossHold / winHold : null;
  const figures = {
    averageWinMinutes: round(winHold / 60, 1),
    averageLossMinutes: round(lossHold / 60, 1),
    lossToWinHoldRatio: ratio === null ? null : round(ratio, 2),
  };
  if (wins.length < 2 || losses.length < 2 || ratio === null) {
    return {
      key: "holding_losers",
      level: "not_enough_data",
      summary: "Needs at least two wins and two losses.",
      figures,
    };
  }
  const level = ratio > 2 ? "concern" : ratio > 1.3 ? "watch" : "good";
  const summary =
    level === "good"
      ? "Losing trades were closed about as quickly as winning ones."
      : `Losing trades stayed open ${String(figures.lossToWinHoldRatio ?? 0)} times longer than winning ones.`;
  return { key: "holding_losers", level, summary, figures };
}

function movingStops(state: AccountState, trades: ClosedTrade[]): BehaviourFinding {
  const wider = state.events.filter((event) => event.type === "stop_moved" && event.wider).length;
  const all = [...trades, ...state.positions];
  const noStop = all.filter((trade) => trade.stopLoss === null).length;
  const figures = {
    stopsMovedFurtherAway: wider,
    tradesWithoutStopPercent: all.length === 0 ? null : round((noStop / all.length) * 100, 1),
  };
  if (all.length === 0) {
    return { key: "moving_stops", level: "not_enough_data", summary: "No trades yet.", figures };
  }
  const level =
    wider >= 3 ? "concern" : wider >= 1 || noStop / all.length > 0.25 ? "watch" : "good";
  const summary =
    wider === 0
      ? "Stops were never moved further away once a trade was open."
      : `A stop was moved further away ${wider} time${wider === 1 ? "" : "s"}, taking on more risk.`;
  return { key: "moving_stops", level, summary, figures };
}

function riskConsistency(state: AccountState, trades: ClosedTrade[]): BehaviourFinding {
  const risks = trades
    .filter((trade) => trade.stopLoss !== null)
    .map((trade) =>
      riskAtStop(trade.side, trade.entryPrice, trade.stopLoss ?? trade.entryPrice, trade.lots),
    )
    .filter((risk) => risk > 0);
  const mean = average(risks);
  const deviation =
    risks.length < 2
      ? 0
      : Math.sqrt(risks.reduce((sum, risk) => sum + (risk - mean) ** 2, 0) / (risks.length - 1));
  const variation = mean > 0 ? deviation / mean : null;
  const figures = {
    averageRiskPercent:
      state.startingBalance > 0 ? round((mean / state.startingBalance) * 100, 2) : null,
    largestRiskPercent:
      state.startingBalance > 0 && risks.length > 0
        ? round((Math.max(...risks) / state.startingBalance) * 100, 2)
        : null,
    variation: variation === null ? null : round(variation, 2),
  };
  if (risks.length < 5 || variation === null) {
    return {
      key: "risk_consistency",
      level: "not_enough_data",
      summary: "Needs at least five trades with a stop.",
      figures,
    };
  }
  const level = variation < 0.35 ? "good" : variation < 0.75 ? "watch" : "concern";
  const summary =
    level === "good"
      ? `About ${String(figures.averageRiskPercent ?? 0)}% of the account was risked on each trade, kept steady.`
      : `The amount risked changed a lot between trades (largest ${String(figures.largestRiskPercent ?? 0)}% of the account).`;
  return { key: "risk_consistency", level, summary, figures };
}

function ruleDiscipline(state: AccountState): BehaviourFinding {
  const breaks = state.ruleBreaks.length;
  const limitCodes = new Set([
    "risk_limit",
    "lot_limit",
    "total_lot_limit",
    "daily_trade_limit",
    "order_speed_limit",
  ]);
  const rejected = state.events.filter(
    (event) => event.type === "order_rejected" && limitCodes.has(event.code),
  ).length;
  const figures = { ruleBreaks: breaks, ordersStoppedByLimits: rejected };
  const level = breaks > 0 ? "concern" : rejected > 2 ? "watch" : "good";
  const summary =
    breaks > 0
      ? `Reached a loss limit ${breaks} time${breaks === 1 ? "" : "s"}.`
      : rejected > 2
        ? `No loss limit was reached, but ${rejected} orders went over a limit.`
        : "Stayed inside every rule.";
  return { key: "rule_discipline", level, summary, figures };
}

function shockReaction(
  state: AccountState,
  trades: ClosedTrade[],
  timeline: MarketTimeline,
): BehaviourFinding {
  const shocks = timeline
    .filter((segment) => SHOCK_KINDS.has(segment.kind))
    .map((segment) => segment.startMinute * 60);
  // Open positions count as still open at the end of time.
  const all = [
    ...trades.map((trade) => ({
      openedAt: trade.openedAt,
      closedAt: trade.closedAt,
      stopLoss: trade.stopLoss,
    })),
    ...state.positions.map((position) => ({
      openedAt: position.openedAt,
      closedAt: Number.POSITIVE_INFINITY,
      stopLoss: position.stopLoss,
    })),
  ];
  let openedDuring = 0;
  let unprotected = 0;
  let panicCloses = 0;
  // Only sudden moves the trader was in: a trade open when it hit, or opened straight after.
  const faced = shocks.filter((start) => {
    const end = start + SHOCK_WINDOW_SECONDS;
    return all.some(
      (trade) =>
        (trade.openedAt < start && trade.closedAt >= start) ||
        (trade.openedAt >= start && trade.openedAt < end),
    );
  });
  for (const start of faced) {
    const end = start + SHOCK_WINDOW_SECONDS;
    openedDuring += all.filter((trade) => trade.openedAt >= start && trade.openedAt < end).length;
    unprotected += all.filter(
      (trade) => trade.openedAt < start && trade.closedAt >= start && trade.stopLoss === null,
    ).length;
    panicCloses += trades.filter(
      (trade) =>
        trade.reason === "manual" &&
        trade.closedAt >= start &&
        trade.closedAt < end &&
        trade.profit < 0,
    ).length;
  }
  const figures = {
    shocks: faced.length,
    tradesOpenedDuringShocks: openedDuring,
    openTradesWithoutStop: unprotected,
    lossesClosedInPanic: panicCloses,
  };
  if (faced.length === 0) {
    return {
      key: "shock_reaction",
      level: "not_enough_data",
      summary:
        shocks.length === 0
          ? "There were no sudden moves in the market to react to."
          : "No trades were open during a sudden move.",
      figures,
    };
  }
  const level =
    unprotected > 0 || openedDuring >= 3 * faced.length
      ? "concern"
      : panicCloses > 0
        ? "watch"
        : "good";
  const summary =
    level === "good"
      ? "Stayed calm through the sudden moves: trades were protected and not rushed."
      : unprotected > 0
        ? `${unprotected} trade${unprotected === 1 ? " was" : "s were"} open without a stop when a sudden move hit.`
        : openedDuring >= 3 * faced.length
          ? `${openedDuring} trades were opened in the 15 minutes after sudden moves.`
          : `${panicCloses} losing trade${panicCloses === 1 ? " was" : "s were"} closed in a hurry during a sudden move.`;
  return { key: "shock_reaction", level, summary, figures };
}

const PENALTY: Record<BehaviourLevel, number> = {
  good: 0,
  watch: 6,
  concern: 15,
  not_enough_data: 0,
};

export function buildBehaviourReport(
  state: AccountState,
  timeline: MarketTimeline,
): BehaviourReport {
  const trades = state.closedTrades;
  const findings = [
    revengeTrading(trades),
    overtrading(trades),
    holdingLosers(trades),
    movingStops(state, trades),
    riskConsistency(state, trades),
    ruleDiscipline(state),
    shockReaction(state, trades, timeline),
  ];
  const judged = findings.filter((finding) => finding.level !== "not_enough_data");
  const disciplineScore =
    judged.length === 0 || trades.length === 0
      ? null
      : Math.max(0, 100 - judged.reduce((sum, finding) => sum + PENALTY[finding.level], 0));
  return { findings, disciplineScore };
}
