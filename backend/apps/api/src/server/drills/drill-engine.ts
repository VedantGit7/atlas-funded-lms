import type { MarketWindow } from "../trading-competitions/engine/market-clock";
import type { ReplayContext } from "../trading-competitions/engine/market-replay";
import { SimulatedMarket } from "../trading-competitions/engine/simulated-market";
import {
  DEFAULT_RULES,
  OUNCES_PER_LOT,
  type CompetitionRules,
  type Side,
} from "../trading-competitions/engine/trading-engine";
import type { DrillCheckResult, DrillChecks, DrillSettings } from "./drills.schemas";

/**
 * The pure parts of a trading drill (competitor plan #13): its market, its
 * clock and the checks on an order. Everything here is deterministic, so it
 * is unit-tested without a database.
 */

/** Gold moves about 1% a day; the drill's market uses the same figure. */
const DAILY_VOLATILITY = 0.01;
/** A longer gap between two requests than this counts as the drill being closed. */
export const MAX_GAP_SECONDS = 20;
/** The chart's made-up clock: drills start at 08:00 on a Monday. */
const CHART_EPOCH = Date.UTC(2027, 0, 4, 8, 0, 0);

const marketCache = new Map<string, SimulatedMarket>();

/** The engine's rules for a drill: no loss limits, the drill's own size and price settings. */
export function drillRules(settings: DrillSettings): CompetitionRules {
  return {
    ...DEFAULT_RULES,
    startingBalance: settings.account.startingBalance,
    leverage: settings.account.leverage,
    spread: settings.market.spread,
    maxLotsPerTrade: 100,
    maxTotalLots: 200,
    maxOpenPositions: 5,
    maxTradesPerDay: null,
    maxOrdersPerMinute: 30,
    // The drill's own checks mark a missing stop; the engine still places the order.
    stopLossRequired: false,
    takeProfitRequired: false,
    maxRiskPerTradePercent: null,
    allowHedging: true,
    dailyLossPercent: null,
    overallLossPercent: null,
  };
}

export function drillMarket(settings: DrillSettings, seed: string): SimulatedMarket {
  const key = `${seed}:${JSON.stringify(settings.market)}`;
  const cached = marketCache.get(key);
  if (cached) return cached;
  const market = new SimulatedMarket({
    seed,
    startPrice: settings.market.startPrice,
    dailyVolatility: DAILY_VOLATILITY,
    segments: [{ kind: settings.market.scenario, minutes: settings.market.minutes }],
  });
  if (marketCache.size >= 64) {
    const oldest = marketCache.keys().next().value;
    if (oldest !== undefined) marketCache.delete(oldest);
  }
  marketCache.set(key, market);
  return market;
}

export function drillContext(settings: DrillSettings, seed: string): ReplayContext {
  const market = drillMarket(settings, seed);
  const window: MarketWindow = {
    opensAt: CHART_EPOCH,
    closesAt: CHART_EPOCH + market.totalSeconds * 1000,
    offset: 0,
    day: 0,
  };
  return { market, windows: [window], rules: drillRules(settings) };
}

/**
 * Where the drill's market has got to. It only runs while the learner has
 * the drill open: a gap longer than MAX_GAP_SECONDS between two requests
 * (the learner left) adds at most that much, so an attempt can be resumed.
 */
export function nextMarketSecond(args: {
  marketSecond: number;
  lastSeenAt: Date;
  now: Date;
  speed: number;
  totalSeconds: number;
}): number {
  const realSeconds = Math.min(
    MAX_GAP_SECONDS,
    Math.max(0, (args.now.getTime() - args.lastSeenAt.getTime()) / 1000),
  );
  return Math.min(args.totalSeconds, args.marketSecond + Math.round(realSeconds * args.speed));
}

export function chartTime(minute: number): number {
  return CHART_EPOCH + minute * 60_000;
}

function dollars(value: number): string {
  return `$${value.toFixed(2)}`;
}

/** The checks in plain words, for the learner's task card. */
export function drillChecklist(checks: DrillChecks): string[] {
  const lines: string[] = [];
  if (checks.side !== "any") lines.push(checks.side === "buy" ? "Open a buy" : "Open a sell");
  if (checks.stopLossRequired) lines.push("Set a stop loss");
  if (checks.minStopDistance !== null && checks.maxStopDistance !== null) {
    lines.push(
      `Stop loss between ${dollars(checks.minStopDistance)} and ${dollars(checks.maxStopDistance)} from the price`,
    );
  } else if (checks.maxStopDistance !== null) {
    lines.push(`Stop loss no more than ${dollars(checks.maxStopDistance)} from the price`);
  } else if (checks.minStopDistance !== null) {
    lines.push(`Stop loss at least ${dollars(checks.minStopDistance)} from the price`);
  }
  if (checks.maxRiskPercent !== null) {
    lines.push(`Risk no more than ${String(checks.maxRiskPercent)}% of your balance`);
  }
  if (checks.takeProfitRequired) lines.push("Set a take profit");
  if (checks.minRewardRisk !== null) {
    lines.push(`Aim for at least ${String(checks.minRewardRisk)} times what you risk`);
  }
  if (checks.minLots !== null && checks.maxLots !== null) {
    lines.push(`Trade between ${checks.minLots.toFixed(2)} and ${checks.maxLots.toFixed(2)} lots`);
  } else if (checks.maxLots !== null) {
    lines.push(`Trade no more than ${checks.maxLots.toFixed(2)} lots`);
  } else if (checks.minLots !== null) {
    lines.push(`Trade at least ${checks.minLots.toFixed(2)} lots`);
  }
  return lines;
}

export type FilledOrder = {
  side: Side;
  lots: number;
  entryPrice: number;
  stopLoss: number | null;
  takeProfit: number | null;
};

/** Checks an order as it was filled against the drill's rules. */
export function checkDrillOrder(
  checks: DrillChecks,
  order: FilledOrder,
  balance: number,
): { passed: boolean; results: DrillCheckResult[] } {
  const results: DrillCheckResult[] = [];
  const stopDistance =
    order.stopLoss === null
      ? null
      : Math.round(Math.abs(order.entryPrice - order.stopLoss) * 100) / 100;
  const targetDistance =
    order.takeProfit === null
      ? null
      : Math.round(Math.abs(order.takeProfit - order.entryPrice) * 100) / 100;

  if (checks.side !== "any") {
    results.push({
      key: "side",
      label: checks.side === "buy" ? "Opened a buy" : "Opened a sell",
      passed: order.side === checks.side,
      detail: order.side === checks.side ? null : `You opened a ${order.side}.`,
    });
  }
  if (checks.stopLossRequired) {
    results.push({
      key: "stop_loss",
      label: "Set a stop loss",
      passed: order.stopLoss !== null,
      detail: order.stopLoss === null ? "This trade has no stop loss." : null,
    });
  }
  if (checks.minStopDistance !== null || checks.maxStopDistance !== null) {
    const tooClose =
      stopDistance !== null &&
      checks.minStopDistance !== null &&
      stopDistance < checks.minStopDistance;
    const tooFar =
      stopDistance !== null &&
      checks.maxStopDistance !== null &&
      stopDistance > checks.maxStopDistance;
    results.push({
      key: "stop_distance",
      label: "Stop loss distance",
      passed: stopDistance !== null && !tooClose && !tooFar,
      detail:
        stopDistance === null
          ? "Set a stop loss to check its distance."
          : tooClose || tooFar
            ? `Your stop was ${dollars(stopDistance)} from the price.`
            : null,
    });
  }
  if (checks.maxRiskPercent !== null) {
    const risk = stopDistance === null ? null : stopDistance * OUNCES_PER_LOT * order.lots;
    const riskPercent = risk === null || balance <= 0 ? null : (risk / balance) * 100;
    results.push({
      key: "risk",
      label: `Risk no more than ${String(checks.maxRiskPercent)}%`,
      passed: riskPercent !== null && riskPercent <= checks.maxRiskPercent + 1e-9,
      detail:
        riskPercent === null
          ? "Without a stop loss, the risk has no limit."
          : riskPercent > checks.maxRiskPercent + 1e-9
            ? `You risked ${dollars(risk ?? 0)}, ${riskPercent.toFixed(2)}% of your balance.`
            : null,
    });
  }
  if (checks.takeProfitRequired) {
    results.push({
      key: "take_profit",
      label: "Set a take profit",
      passed: order.takeProfit !== null,
      detail: order.takeProfit === null ? "This trade has no take profit." : null,
    });
  }
  if (checks.minRewardRisk !== null) {
    const ratio =
      stopDistance === null || targetDistance === null || stopDistance === 0
        ? null
        : targetDistance / stopDistance;
    results.push({
      key: "reward_risk",
      label: `Target at least ${String(checks.minRewardRisk)} times the risk`,
      passed: ratio !== null && ratio >= checks.minRewardRisk - 1e-9,
      detail:
        ratio === null
          ? "Set both a stop loss and a take profit."
          : ratio < checks.minRewardRisk - 1e-9
            ? `Your target was ${ratio.toFixed(2)} times the risk.`
            : null,
    });
  }
  if (checks.minLots !== null || checks.maxLots !== null) {
    const small = checks.minLots !== null && order.lots < checks.minLots - 1e-9;
    const large = checks.maxLots !== null && order.lots > checks.maxLots + 1e-9;
    results.push({
      key: "size",
      label: "Trade size",
      passed: !small && !large,
      detail: small || large ? `You traded ${order.lots.toFixed(2)} lots.` : null,
    });
  }
  return { passed: results.every((result) => result.passed), results };
}
