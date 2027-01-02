/**
 * Catching an account up with the market.
 *
 * The server does not tick every account every second. Instead, whenever an
 * account is read or changed, it is replayed from the last market second it
 * saw to now: stops, targets, loss limits, stop-out, new trading days and
 * market breaks all happen at the second they would have happened live.
 *
 * Replaying every second would be slow for an account left alone for days,
 * so whole minutes are checked first against their candle: only a minute in
 * which a stop, target or limit could trigger is replayed second by second.
 * Other minutes just update the highest equity and the worst drawdown from
 * the candle's prices.
 */

import type { MarketWindow } from "./market-clock";
import { quoteFromMid, type SimulatedMarket } from "./simulated-market";
import {
  advance,
  closeAllPositions,
  equityOf,
  type AccountState,
  type CompetitionRules,
  type Moment,
} from "./trading-engine";

const SECONDS_PER_MINUTE = 60;

export type ReplayContext = {
  market: SimulatedMarket;
  windows: MarketWindow[];
  rules: CompetitionRules;
};

/** The trading day a market second belongs to. */
export function dayOfSecond(windows: MarketWindow[], second: number): number {
  let day = 0;
  for (const window of windows) {
    if (second >= window.offset) day = window.day;
    else break;
  }
  return day;
}

/** Market seconds at which a window closes (market breaks follow them). */
function windowEnds(windows: MarketWindow[]): number[] {
  return windows.map(
    (window) => window.offset + Math.floor((window.closesAt - window.opensAt) / 1000),
  );
}

function quoteAt(context: ReplayContext, second: number) {
  return quoteFromMid(context.market.midAt(second), context.rules.spread);
}

/**
 * Equity as a straight line in the mid price while the open positions stay
 * the same: equity(mid) = base + slope × mid.
 */
function equityLine(state: AccountState, spread: number): { base: number; slope: number } {
  const half = spread / 2;
  let base = state.balance;
  let slope = 0;
  for (const position of state.positions) {
    const units = position.lots * 100 * (position.side === "buy" ? 1 : -1);
    const exitOffset = position.side === "buy" ? -half : half;
    slope += units;
    base += units * (exitOffset - position.entryPrice);
  }
  return { base, slope };
}

/** Could anything trigger while the mid price moves between `low` and `high`? */
function mayTrigger(
  state: AccountState,
  rules: CompetitionRules,
  low: number,
  high: number,
): boolean {
  if (state.positions.length === 0) return false;
  const half = rules.spread / 2;
  for (const position of state.positions) {
    const buy = position.side === "buy";
    if (position.stopLoss !== null) {
      const level = buy ? position.stopLoss + half : position.stopLoss - half;
      if (buy ? low <= level : high >= level) return true;
    }
    if (position.takeProfit !== null) {
      const level = buy ? position.takeProfit + half : position.takeProfit - half;
      if (buy ? high >= level : low <= level) return true;
    }
  }
  const { base, slope } = equityLine(state, rules.spread);
  const atLow = base + slope * low;
  const atHigh = base + slope * high;
  const worst = Math.min(atLow, atHigh);
  const best = Math.max(atLow, atHigh);
  const thresholds: number[] = [];
  const margin = state.positions.reduce(
    (sum, position) => sum + (position.entryPrice * 100 * position.lots) / rules.leverage,
    0,
  );
  thresholds.push((margin * rules.stopOutLevelPercent) / 100);
  if (rules.dailyLossPercent !== null) {
    thresholds.push(state.dayStartEquity * (1 - rules.dailyLossPercent / 100));
  }
  if (rules.overallLossPercent !== null) {
    const peak =
      rules.overallLossMode === "trailing"
        ? Math.max(state.peakEquity, best)
        : state.startingBalance;
    thresholds.push(peak * (1 - rules.overallLossPercent / 100));
  }
  return thresholds.some((threshold) => worst <= threshold + 0.01);
}

/** Highest equity and worst drawdown across a minute, from its candle. */
function trackCandle(
  state: AccountState,
  rules: CompetitionRules,
  candle: { open: number; high: number; low: number; close: number },
): AccountState {
  if (state.positions.length === 0) return state;
  const { base, slope } = equityLine(state, rules.spread);
  // The usual assumption: the price visits the extreme nearer the open first.
  const path =
    Math.abs(candle.open - candle.low) < Math.abs(candle.open - candle.high)
      ? [candle.open, candle.low, candle.high, candle.close]
      : [candle.open, candle.high, candle.low, candle.close];
  let { peakEquity, maxDrawdown, maxDrawdownPercent } = state;
  for (const mid of path) {
    const equity = base + slope * mid;
    peakEquity = Math.max(peakEquity, equity);
    const drawdown = peakEquity - equity;
    maxDrawdown = Math.max(maxDrawdown, Math.round(drawdown * 100) / 100);
    maxDrawdownPercent = Math.max(
      maxDrawdownPercent,
      peakEquity > 0 ? (drawdown / peakEquity) * 100 : 0,
    );
  }
  return {
    ...state,
    peakEquity: Math.round(peakEquity * 100) / 100,
    maxDrawdown,
    maxDrawdownPercent,
  };
}

/**
 * Replays the account from `fromSecond` (already applied) up to and including
 * `toSecond`. Returns the account as it stands at `toSecond`.
 */
export function catchUp(
  state: AccountState,
  context: ReplayContext,
  fromSecond: number,
  toSecond: number,
): AccountState {
  const { rules, windows } = context;
  const last = Math.min(toSecond, context.market.totalSeconds);
  if (last <= fromSecond) return state;
  const breaks = rules.holdThroughBreaks ? [] : windowEnds(windows).slice(0, -1);
  const dayStarts = windows.map((window) => window.offset).filter((offset) => offset > 0);

  let next = state;
  const stepSecond = (second: number) => {
    const moment: Moment = { second, day: dayOfSecond(windows, second) };
    next = advance(next, rules, quoteAt(context, second), moment);
    if (breaks.includes(second) && next.positions.length > 0) {
      next = closeAllPositions(next, quoteAt(context, second), moment, "market_break");
    }
  };

  let second = fromSecond + 1;
  while (second <= last) {
    // Day starts and market breaks always get an exact step.
    const exact = dayStarts.includes(second) || breaks.includes(second);
    const minuteStart = second % SECONDS_PER_MINUTE === 0;
    const minute = Math.floor(second / SECONDS_PER_MINUTE);
    const minuteEnd = minute * SECONDS_PER_MINUTE + SECONDS_PER_MINUTE - 1;
    const wholeMinute = minuteStart && minuteEnd <= last;
    const special = [...dayStarts, ...breaks].some((mark) => mark > second && mark <= minuteEnd);
    if (exact || !wholeMinute || special) {
      stepSecond(second);
      second += 1;
      continue;
    }
    if (next.positions.length === 0) {
      // Nothing can happen until the next day start or break: skip ahead.
      const upcoming = [...dayStarts, ...breaks]
        .filter((mark) => mark > second)
        .sort((a, b) => a - b)[0];
      const target = Math.min(last, upcoming === undefined ? last : upcoming - 1);
      if (target === last) {
        stepSecond(last);
        return next;
      }
      second = target + 1;
      continue;
    }
    const [candle] = context.market.candlesBetween(minute, minute + 1);
    if (!candle) {
      stepSecond(second);
      second += 1;
      continue;
    }
    if (mayTrigger(next, rules, candle.low, candle.high)) {
      for (let inner = second; inner <= minuteEnd; inner += 1) stepSecond(inner);
    } else {
      next = trackCandle(next, rules, candle);
    }
    second = minuteEnd + 1;
  }
  return next;
}

/** Equity right now, after catching up. */
export function currentEquity(state: AccountState, context: ReplayContext, second: number): number {
  return equityOf(state, quoteAt(context, second));
}
