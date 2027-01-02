import { describe, expect, it } from "vitest";
import { buildWindows } from "@atlas/api-server/trading-competitions/engine/market-clock";
import {
  catchUp,
  dayOfSecond,
  type ReplayContext,
} from "@atlas/api-server/trading-competitions/engine/market-replay";
import {
  quoteFromMid,
  SimulatedMarket,
} from "@atlas/api-server/trading-competitions/engine/simulated-market";
import {
  advance,
  closeAllPositions,
  DEFAULT_RULES,
  openAccount,
  placeOrder,
  type AccountState,
  type CompetitionRules,
} from "@atlas/api-server/trading-competitions/engine/trading-engine";

const startsAt = new Date("2027-01-04T00:00:00Z");

function context(
  rules: CompetitionRules,
  hours: "always" | "sessions",
  seed: string,
): ReplayContext {
  const windows = buildWindows({
    startsAt,
    endsAt: new Date("2027-01-07T00:00:00Z"),
    hours:
      hours === "always"
        ? { mode: "always" }
        : { mode: "sessions", startMinuteUtc: 600, lengthMinutes: 240, weekdays: [] },
  });
  const total = windows.at(-1);
  const minutes = total
    ? Math.ceil((total.offset + (total.closesAt - total.opensAt) / 1000) / 60)
    : 60;
  const market = new SimulatedMarket({
    seed,
    startPrice: 4000,
    dailyVolatility: 0.012,
    segments: [
      { kind: "choppy", minutes: Math.floor(minutes / 3) },
      { kind: "crash", minutes: Math.floor(minutes / 3) },
      { kind: "uptrend", minutes },
    ],
  });
  return { market, windows, rules };
}

/** The slow, obviously-correct version: every second in turn. */
function bruteForce(
  state: AccountState,
  ctx: ReplayContext,
  from: number,
  to: number,
): AccountState {
  const ends = ctx.windows
    .map((w) => w.offset + Math.floor((w.closesAt - w.opensAt) / 1000))
    .slice(0, -1);
  let next = state;
  for (let second = from + 1; second <= to; second += 1) {
    const moment = { second, day: dayOfSecond(ctx.windows, second) };
    const quote = quoteFromMid(ctx.market.midAt(second), ctx.rules.spread);
    next = advance(next, ctx.rules, quote, moment);
    if (!ctx.rules.holdThroughBreaks && ends.includes(second) && next.positions.length > 0) {
      next = closeAllPositions(next, quote, moment, "market_break");
    }
  }
  return next;
}

function open(
  ctx: ReplayContext,
  orders: Array<{ side: "buy" | "sell"; lots: number; stop: number; target: number | null }>,
) {
  let state = openAccount(ctx.rules, { second: 0, day: 0 });
  orders.forEach((order, index) => {
    const mid = ctx.market.midAt(index);
    const result = placeOrder(
      state,
      ctx.rules,
      {
        side: order.side,
        lots: order.lots,
        stopLoss: order.side === "buy" ? mid - order.stop : mid + order.stop,
        takeProfit:
          order.target === null
            ? null
            : order.side === "buy"
              ? mid + order.target
              : mid - order.target,
        note: null,
      },
      quoteFromMid(mid, ctx.rules.spread),
      { second: index, day: 0 },
    );
    if (!result.ok) throw new Error(result.code);
    state = result.state;
  });
  return state;
}

const rules: CompetitionRules = {
  ...DEFAULT_RULES,
  leverage: 100,
  maxLotsPerTrade: null,
  maxTotalLots: null,
  maxOpenPositions: null,
  maxRiskPerTradePercent: null,
  maxOrdersPerMinute: null,
  allowHedging: true,
};

const summary = (state: AccountState) => ({
  status: state.status,
  balance: state.balance,
  open: state.positions.map((p) => p.id),
  closed: state.closedTrades.map((t) => [t.id, t.reason, t.closedAt, t.exitPrice, t.profit]),
  breaks: state.ruleBreaks,
  days: state.days.map((d) => [d.day, d.startEquity, d.endEquity]),
});

describe("catching an account up with the market", () => {
  const cases: Array<[string, CompetitionRules, "always" | "sessions"]> = [
    ["around the clock", rules, "always"],
    ["in sessions, holding through breaks", rules, "sessions"],
    ["in sessions, closing before breaks", { ...rules, holdThroughBreaks: false }, "sessions"],
    [
      "with a trailing overall limit",
      { ...rules, overallLossMode: "trailing", overallLossPercent: 4 },
      "always",
    ],
  ];
  for (const [name, caseRules, hours] of cases) {
    it(`gives the same result as replaying every second (${name})`, () => {
      for (const seed of ["replay-seed-aaaa", "replay-seed-bbbb", "replay-seed-cccc"]) {
        const ctx = context(caseRules, hours, seed);
        const start = open(ctx, [
          { side: "buy", lots: 0.3, stop: 25, target: 40 },
          { side: "sell", lots: 0.2, stop: 60, target: null },
          { side: "buy", lots: 0.1, stop: 120, target: 200 },
        ]);
        const end = Math.min(ctx.market.totalSeconds, 2 * 86_400);
        // Caught up in a few uneven jumps, as page visits would.
        let fast = start;
        let from = 2;
        for (const to of [1_000, 50_000, 50_060, end]) {
          fast = catchUp(fast, ctx, from, to);
          from = to;
        }
        const slow = bruteForce(start, ctx, 2, end);
        expect(summary(fast)).toEqual(summary(slow));
        // Stops, targets or limits really fired, so the comparison means something.
        expect(slow.closedTrades.length).toBeGreaterThan(0);
        expect(fast.maxDrawdownPercent).toBeGreaterThan(0);
        // The candle shortcut only approximates the path inside a minute.
        expect(Math.abs(fast.maxDrawdownPercent - slow.maxDrawdownPercent)).toBeLessThan(1.5);
      }
    });
  }

  it("skips quickly over time with no open trades", () => {
    const ctx = context(rules, "always", "replay-seed-dddd");
    const started = performance.now();
    const state = catchUp(
      openAccount(rules, { second: 0, day: 0 }),
      ctx,
      0,
      ctx.market.totalSeconds,
    );
    expect(performance.now() - started).toBeLessThan(200);
    expect(state.days.map((day) => day.day)).toEqual([0, 1]);
    expect(state.day).toBe(2);
  });
});
