import { describe, expect, it } from "vitest";
import { buildBehaviourReport } from "@atlas/api-server/trading-competitions/engine/behaviour-report";
import {
  buildWindows,
  momentAt,
  totalMarketSeconds,
  validateClock,
  wallTimeOf,
} from "@atlas/api-server/trading-competitions/engine/market-clock";
import {
  checkQualification,
  computeMetrics,
  DEFAULT_QUALIFICATION,
  rankEntries,
  tradeStyle,
  type RankingEntry,
} from "@atlas/api-server/trading-competitions/engine/ranking";
import {
  quoteFromMid,
  SimulatedMarket,
  validateMarketConfig,
  type MarketConfig,
} from "@atlas/api-server/trading-competitions/engine/simulated-market";
import {
  advance,
  closePosition,
  DEFAULT_RULES,
  equityOf,
  finishAccount,
  modifyPosition,
  openAccount,
  placeOrder,
  type AccountState,
  type CompetitionRules,
  type OrderRequest,
} from "@atlas/api-server/trading-competitions/engine/trading-engine";

const seed = "test-seed-0001";

function market(overrides: Partial<MarketConfig> = {}): SimulatedMarket {
  return new SimulatedMarket({
    seed,
    startPrice: 4000,
    dailyVolatility: 0.01,
    segments: [{ kind: "normal", minutes: 120 }],
    ...overrides,
  });
}

describe("simulated gold market", () => {
  it("gives the same prices for the same seed and different prices for another seed", () => {
    const first = market();
    const again = market();
    const other = market({ seed: "another-seed-99" });
    const seconds = [0, 1, 59, 60, 61, 3599, 7199];
    expect(seconds.map((second) => first.midAt(second))).toEqual(
      seconds.map((second) => again.midAt(second)),
    );
    expect(first.midAt(7199)).not.toBe(other.midAt(7199));
    expect(first.midAt(0)).toBe(4000);
  });

  it("builds candles that match the second-by-second prices", () => {
    const sim = market();
    for (const minute of [0, 17, 119]) {
      const seconds = sim.secondsOfMinute(minute);
      const [candle] = sim.candlesBetween(minute, minute + 1);
      expect(seconds).toHaveLength(60);
      expect(candle?.open).toBe(seconds[0]);
      expect(candle?.high).toBeGreaterThanOrEqual(Math.max(...seconds));
      expect(candle?.low).toBeLessThanOrEqual(Math.min(...seconds));
      expect(sim.midAt(minute * 60 + 30)).toBe(seconds[30]);
      // The close of one minute is the open of the next.
      const [next] = sim.candlesBetween(minute + 1, minute + 2);
      if (next) expect(next.open).toBe(candle?.close);
    }
  });

  it("never shows a price from the future in the chart", () => {
    const sim = market();
    const second = 10 * 60 + 25;
    const candles = sim.candlesUpTo(second, 5);
    const last = candles.at(-1);
    expect(candles).toHaveLength(5);
    expect(last?.minute).toBe(10);
    expect(last?.close).toBe(sim.midAt(second));
  });

  it("moves about as much as gold does on a normal day", () => {
    // 40 days of "normal": the spread of daily moves should be near 1%.
    const sim = market({ segments: [{ kind: "normal", minutes: 40 * 1440 }] });
    const moves: number[] = [];
    for (let day = 0; day < 40; day += 1) {
      const open = sim.midAt(day * 86_400);
      const close = sim.midAt((day + 1) * 86_400);
      moves.push(Math.log(close / open));
    }
    const mean = moves.reduce((sum, move) => sum + move, 0) / moves.length;
    const deviation = Math.sqrt(
      moves.reduce((sum, move) => sum + (move - mean) ** 2, 0) / (moves.length - 1),
    );
    expect(deviation).toBeGreaterThan(0.006);
    expect(deviation).toBeLessThan(0.015);
  });

  it("plays the scenarios: trends, a crash, a spike and gaps", () => {
    const up = market({ segments: [{ kind: "uptrend", minutes: 1440, strength: 2 }] });
    expect(up.midAt(86_400)).toBeGreaterThan(4000 * 1.01);
    const down = market({ segments: [{ kind: "downtrend", minutes: 1440, strength: 2 }] });
    expect(down.midAt(86_400)).toBeLessThan(4000 * 0.99);

    const crash = market({
      segments: [
        { kind: "calm_range", minutes: 60 },
        { kind: "crash", minutes: 60 },
      ],
    });
    const beforeCrash = crash.midAt(3600);
    const lowAfter = Math.min(...crash.candlesBetween(60, 75).map((candle) => candle.low));
    expect(lowAfter).toBeLessThan(beforeCrash * 0.985);

    const spike = market({
      segments: [
        { kind: "calm_range", minutes: 60 },
        { kind: "spike", minutes: 60 },
      ],
    });
    const highAfter = Math.max(...spike.candlesBetween(60, 75).map((candle) => candle.high));
    expect(highAfter).toBeGreaterThan(spike.midAt(3600) * 1.015);

    const gap = market({
      segments: [
        { kind: "calm_range", minutes: 30 },
        { kind: "gap_up", minutes: 30 },
      ],
    });
    expect(gap.midAt(1801) / gap.midAt(1800)).toBeGreaterThan(1.007);
    expect(gap.timeline()).toEqual([
      { kind: "calm_range", startMinute: 0, endMinute: 30 },
      { kind: "gap_up", startMinute: 30, endMinute: 60 },
    ]);
  });

  it("keeps a calm range near where it started", () => {
    const sim = market({ segments: [{ kind: "calm_range", minutes: 1440 }] });
    const prices = sim.candlesBetween(0, 1440).map((candle) => candle.close);
    expect(Math.max(...prices) / Math.min(...prices)).toBeLessThan(1.02);
  });

  it("refuses a plan that cannot run", () => {
    expect(
      validateMarketConfig({ seed: "short", startPrice: 0, dailyVolatility: 0.5, segments: [] }),
    ).toHaveLength(4);
    expect(() => market({ segments: [{ kind: "normal", minutes: 63 * 1440 }] })).toThrow(/62 days/);
  });

  it("puts the spread around the mid price", () => {
    expect(quoteFromMid(4000, 0.3)).toEqual({ bid: 3999.85, ask: 4000.15 });
  });
});

/* ------------------------------------------------------------------------ */

const rules: CompetitionRules = {
  ...DEFAULT_RULES,
  startingBalance: 10_000,
  leverage: 20,
  spread: 0.2,
  maxLotsPerTrade: 1,
  maxTotalLots: 2,
  maxOpenPositions: 3,
  maxTradesPerDay: 5,
  maxOrdersPerMinute: 3,
  maxRiskPerTradePercent: 2,
  dailyLossPercent: 5,
  overallLossPercent: 10,
};

const at = (second: number, day = 0) => ({ second, day });
const quote = (mid: number) => quoteFromMid(mid, rules.spread);
const buy = (extra: Partial<OrderRequest> = {}): OrderRequest => ({
  side: "buy",
  lots: 0.1,
  stopLoss: 3990,
  takeProfit: null,
  note: null,
  ...extra,
});

function mustPlace(
  state: AccountState,
  order: OrderRequest,
  mid: number,
  second: number,
  day = 0,
  useRules = rules,
) {
  const result = placeOrder(state, useRules, order, quote(mid), at(second, day));
  if (!result.ok) throw new Error(`Order refused: ${result.code}`);
  return result.state;
}

describe("trading engine", () => {
  it("fills buys at the ask and sells at the bid, and counts profit per 100 ounces", () => {
    let state = openAccount(rules, at(0));
    state = mustPlace(state, buy(), 4000, 0);
    expect(state.positions[0]?.entryPrice).toBe(4000.1);
    // Mid 4010: the buy closes at the bid, 4009.90. (4009.90 - 4000.10) × 100 × 0.1 = 98.
    expect(equityOf(state, quote(4010))).toBe(10_098);
    const closed = closePosition(state, "p1", quote(4010), at(60));
    expect(closed.ok && closed.state.balance).toBe(10_098);

    let short = openAccount(rules, at(0));
    short = mustPlace(
      short,
      { side: "sell", lots: 0.1, stopLoss: 4010, takeProfit: null, note: null },
      4000,
      0,
    );
    expect(short.positions[0]?.entryPrice).toBe(3999.9);
    expect(equityOf(short, quote(3990))).toBe(10_098);
  });

  it("closes at the stop, or at the first price after a jump over the stop", () => {
    let state = mustPlace(openAccount(rules, at(0)), buy({ stopLoss: 3990 }), 4000, 0);
    state = advance(state, rules, quote(3985), at(10));
    const trade = state.closedTrades[0];
    expect(trade?.reason).toBe("stop_loss");
    // The bid jumped from above 3990 to 3984.90, so that is the fill.
    expect(trade?.exitPrice).toBe(3984.9);
    expect(trade?.profit).toBe(-152);
  });

  it("fills a take profit at its level", () => {
    let state = mustPlace(openAccount(rules, at(0)), buy({ takeProfit: 4005 }), 4000, 0);
    state = advance(state, rules, quote(4008), at(10));
    expect(state.closedTrades[0]).toMatchObject({ reason: "take_profit", exitPrice: 4005 });
  });

  it("applies the admin's limits to every order", () => {
    const fresh = openAccount(rules, at(0));
    const refuse = (
      order: OrderRequest,
      state: AccountState = fresh,
      second = 0,
      useRules = rules,
    ) => {
      const result = placeOrder(state, useRules, order, quote(4000), at(second));
      return result.ok ? "ok" : result.code;
    };
    expect(refuse(buy({ lots: 0.015 }))).toBe("invalid_size");
    expect(refuse(buy({ lots: 1.5 }))).toBe("lot_limit");
    expect(refuse(buy({ stopLoss: null }))).toBe("stop_loss_required");
    expect(refuse(buy({ stopLoss: 4001 }))).toBe("invalid_stop_loss");
    expect(refuse(buy({ takeProfit: 3999 }))).toBe("invalid_take_profit");
    // 1 lot with a $30 stop risks $3,000: more than 2% of $10,000.
    expect(refuse(buy({ lots: 1, stopLoss: 3970 }))).toBe("risk_limit");
    expect(refuse(buy(), fresh, 0, { ...rules, noteRequired: true })).toBe("note_required");
    expect(refuse(buy(), fresh, 0, { ...rules, takeProfitRequired: true })).toBe(
      "take_profit_required",
    );
    // Without leverage, 0.02 lots ($8,000 of gold) fits in $10,000; 1 lot does not.
    expect(refuse(buy({ lots: 0.02 }), fresh, 0, { ...rules, leverage: 1 })).toBe("ok");
    expect(refuse(buy({ lots: 1, stopLoss: 3999 }), fresh, 0, { ...rules, leverage: 1 })).toBe(
      "insufficient_margin",
    );

    const held = mustPlace(fresh, buy(), 4000, 0);
    expect(
      refuse({ side: "sell", lots: 0.1, stopLoss: 4010, takeProfit: null, note: null }, held, 1),
    ).toBe("hedging_not_allowed");
    let busy = mustPlace(held, buy(), 4000, 1);
    busy = mustPlace(busy, buy(), 4000, 2);
    expect(refuse(buy(), busy, 3)).toBe("open_position_limit");
    const speedy = closePosition(busy, "p1", quote(4000), at(3));
    expect(speedy.ok && refuse(buy(), speedy.state, 30)).toBe("order_speed_limit");
    expect(speedy.ok && refuse(buy(), speedy.state, 61)).toBe("ok");

    // One lot is 100 ounces (about $400,000), so this needs 1:100 leverage.
    const roomy = { ...rules, leverage: 100 };
    const big = mustPlace(fresh, buy({ lots: 1, stopLoss: 3999 }), 4000, 0, 0, roomy);
    const bigger = mustPlace(big, buy({ lots: 1, stopLoss: 3999 }), 4000, 1, 0, roomy);
    expect(refuse(buy({ lots: 0.01 }), bigger, 2, roomy)).toBe("total_lot_limit");
  });

  it("limits trades per day and resets them the next day", () => {
    const loose = { ...rules, maxOrdersPerMinute: null, maxTradesPerDay: 2 };
    let state = openAccount(loose, at(0));
    state = mustPlace(state, buy(), 4000, 0, 0, loose);
    state = mustPlace(state, buy(), 4000, 1, 0, loose);
    state = closePosition(state, "p1", quote(4000), at(2)).state;
    state = closePosition(state, "p2", quote(4000), at(3)).state;
    expect(placeOrder(state, loose, buy(), quote(4000), at(4)).ok).toBe(false);
    state = advance(state, loose, quote(4000), at(86_400, 1));
    expect(placeOrder(state, loose, buy(), quote(4000), at(86_401, 1)).ok).toBe(true);
  });

  it("pauses the account for the day at the daily loss limit, then reopens it", () => {
    const wide = { ...rules, maxRiskPerTradePercent: null, stopLossRequired: false };
    let state = mustPlace(
      openAccount(wide, at(0)),
      buy({ lots: 0.2, stopLoss: null }),
      4000,
      0,
      0,
      wide,
    );
    // Down $504 on $10,000: past the 5% daily limit.
    state = advance(state, wide, quote(3975), at(60));
    expect(state.status).toBe("paused_for_day");
    expect(state.positions).toHaveLength(0);
    expect(state.closedTrades[0]?.reason).toBe("daily_loss_limit");
    expect(placeOrder(state, wide, buy(), quote(3975), at(61)).ok).toBe(false);
    state = advance(state, wide, quote(3975), at(86_400, 1));
    expect(state.status).toBe("active");
    expect(state.days[0]).toMatchObject({ day: 0, startEquity: 10_000 });
  });

  it("removes the account from the ranking at the overall loss limit", () => {
    const wide: CompetitionRules = {
      ...rules,
      maxRiskPerTradePercent: null,
      stopLossRequired: false,
      dailyLossPercent: null,
    };
    let state = mustPlace(
      openAccount(wide, at(0)),
      buy({ lots: 0.2, stopLoss: null }),
      4000,
      0,
      0,
      wide,
    );
    // Down $1,024: past the 10% overall limit.
    state = advance(state, wide, quote(3949), at(60));
    expect(state.status).toBe("removed_from_ranking");
    expect(state.ruleBreaks[0]).toMatchObject({ rule: "overall_loss_limit" });
    // They may keep trading, outside the ranking.
    expect(placeOrder(state, wide, buy({ stopLoss: null }), quote(3949), at(61)).ok).toBe(true);
  });

  it("closes everything when equity falls below the stop-out level", () => {
    const risky: CompetitionRules = {
      ...rules,
      leverage: 100,
      maxLotsPerTrade: null,
      maxTotalLots: null,
      maxRiskPerTradePercent: null,
      stopLossRequired: false,
      dailyLossPercent: null,
      overallLossPercent: null,
    };
    let state = mustPlace(
      openAccount(risky, at(0)),
      buy({ lots: 2, stopLoss: null }),
      4000,
      0,
      0,
      risky,
    );
    // Margin is $8,000; a $48 fall loses $9,620 and leaves far less than half of it.
    state = advance(state, risky, quote(3952), at(60));
    expect(state.positions).toHaveLength(0);
    expect(state.closedTrades[0]?.reason).toBe("stop_out");
  });

  it("records a stop moved further away", () => {
    let state = mustPlace(openAccount(rules, at(0)), buy({ stopLoss: 3990 }), 4000, 0);
    const moved = modifyPosition(
      state,
      rules,
      "p1",
      { stopLoss: 3985, takeProfit: null },
      quote(4000),
      at(30),
    );
    expect(moved.ok).toBe(true);
    state = moved.state;
    expect(state.events.at(-1)).toMatchObject({ type: "stop_moved", wider: true });
    const tighter = modifyPosition(
      state,
      rules,
      "p1",
      { stopLoss: 3995, takeProfit: null },
      quote(4000),
      at(40),
    );
    expect(tighter.state.events.at(-1)).toMatchObject({ type: "stop_moved", wider: false });
  });

  it("tracks the worst drawdown and closes everything at the end", () => {
    let state = mustPlace(openAccount(rules, at(0)), buy({ stopLoss: 3910, lots: 0.02 }), 4000, 0);
    state = advance(state, rules, quote(4050), at(60));
    state = advance(state, rules, quote(4000), at(120));
    expect(state.maxDrawdown).toBe(100);
    state = finishAccount(state, quote(4020), at(180));
    expect(state.positions).toHaveLength(0);
    expect(state.closedTrades[0]?.reason).toBe("competition_end");
    expect(state.days).toHaveLength(1);
  });
});

/* ------------------------------------------------------------------------ */

function account(
  trades: Array<{ profit: number; day: number; hold?: number; lots?: number }>,
): AccountState {
  let state = openAccount(rules, at(0));
  let clock = 0;
  const days = new Map<number, number>();
  for (const [index, trade] of trades.entries()) {
    clock += 1000;
    state = {
      ...state,
      balance: state.balance + trade.profit,
      closedTrades: [
        ...state.closedTrades,
        {
          id: `t${index}`,
          side: "buy",
          lots: trade.lots ?? 0.1,
          entryPrice: 4000,
          stopLoss: 3990,
          takeProfit: null,
          openedAt: clock,
          openedDay: trade.day,
          note: null,
          exitPrice: 4000,
          closedAt: clock + (trade.hold ?? 300),
          closedDay: trade.day,
          profit: trade.profit,
          reason: "manual",
        },
      ],
    };
    days.set(trade.day, (days.get(trade.day) ?? 0) + trade.profit);
  }
  let equity = 10_000;
  const dayResults = [...days.entries()].map(([day, profit]) => {
    const result = { day, startEquity: equity, endEquity: equity + profit };
    equity += profit;
    return result;
  });
  return {
    ...state,
    days: dayResults,
    day: (dayResults.at(-1)?.day ?? 0) + 1,
    dayStartEquity: equity,
  };
}

describe("results and ranking", () => {
  it("works out the figures and who qualifies", () => {
    const state = {
      ...account([
        { profit: 100, day: 0 },
        { profit: -50, day: 1 },
        { profit: 120, day: 2 },
        { profit: 80, day: 3 },
        { profit: 60, day: 4 },
      ]),
      maxDrawdownPercent: 0.5,
    };
    const metrics = computeMetrics(state, 10_310, rules, DEFAULT_QUALIFICATION);
    expect(metrics).toMatchObject({
      profit: 310,
      returnPercent: 3.1,
      // The drawdown is floored at 1%, so a tiny drop cannot inflate the score.
      returnOverDrawdown: 3.1,
      countedTrades: 5,
      winRate: 80,
      tradingDays: 5,
    });
    expect(metrics.bestDayShare).toBeCloseTo(38.7, 1);
    const result = checkQualification(state, metrics, DEFAULT_QUALIFICATION);
    expect(result.reasons).toEqual(["Needs 10 closed trades (has 5)."]);
    expect(
      checkQualification(state, metrics, { ...DEFAULT_QUALIFICATION, minClosedTrades: 5 })
        .qualified,
    ).toBe(true);
  });

  it("describes how someone traded: averages, runs and best and worst trades", () => {
    const trade = (profit: number, minutes: number, side: "buy" | "sell" = "buy") => ({
      profit,
      openedAt: 1000,
      closedAt: 1000 + minutes * 60,
      side,
    });
    const style = tradeStyle([
      trade(100, 10),
      trade(50, 20, "sell"),
      trade(-40, 30),
      trade(-60, 40, "sell"),
      trade(-20, 50),
      trade(0, 0),
      trade(30, 60),
    ]);
    expect(style).toEqual({
      averageWin: 60,
      averageLoss: -40,
      averageHoldMinutes: 30,
      longestWinStreak: 2,
      longestLossStreak: 3,
      bestTrade: 100,
      worstTrade: -60,
      buyShare: 71.4,
    });
    expect(tradeStyle([])).toEqual({
      averageWin: null,
      averageLoss: null,
      averageHoldMinutes: null,
      longestWinStreak: 0,
      longestLossStreak: 0,
      bestTrade: null,
      worstTrade: null,
      buyShare: null,
    });
  });

  it("flags a result that came from one lucky day", () => {
    const state = account([
      { profit: 900, day: 0 },
      { profit: 10, day: 1 },
    ]);
    const metrics = computeMetrics(state, 10_910, rules, DEFAULT_QUALIFICATION);
    const result = checkQualification(state, metrics, {
      ...DEFAULT_QUALIFICATION,
      minTradingDays: null,
      minClosedTrades: null,
    });
    expect(result.qualified).toBe(false);
    expect(result.reasons[0]).toMatch(/best day made 98.9%/);
  });

  const entry = (
    participantId: string,
    figures: Partial<RankingEntry["metrics"]>,
    qualified = true,
    reachedAt = 0,
  ): RankingEntry => ({
    participantId,
    qualified,
    reachedAt,
    judgedScore: null,
    metrics: {
      finalEquity: 10_000,
      profit: 0,
      returnPercent: 0,
      closedProfit: 0,
      maxDrawdownPercent: 1,
      returnOverDrawdown: 0,
      closedTrades: 10,
      countedTrades: 10,
      winRate: 50,
      tradingDays: 5,
      bestDayShare: 30,
      consistencyScore: 70,
      sharpe: null,
      sortino: null,
      ruleBreaks: 0,
      ruleScore: 100,
      ...figures,
    },
  });

  it("puts the careful trader above the gambler in the risk-adjusted ranking", () => {
    const gambler = entry("gambler", {
      returnPercent: 40,
      maxDrawdownPercent: 35,
      returnOverDrawdown: 1.14,
      consistencyScore: 20,
      ruleScore: 75,
    });
    const careful = entry("careful", {
      returnPercent: 8,
      maxDrawdownPercent: 2,
      returnOverDrawdown: 4,
      consistencyScore: 75,
    });
    const flat = entry("flat", {
      returnPercent: 0.5,
      maxDrawdownPercent: 1,
      returnOverDrawdown: 0.5,
      consistencyScore: 60,
    });
    const out = entry("out", { returnPercent: 90, returnOverDrawdown: 9 }, false);

    const riskAdjusted = rankEntries(
      [gambler, careful, flat, out],
      "risk_adjusted",
      "smaller_drawdown",
    );
    expect(riskAdjusted.map((item) => [item.participantId, item.rank])).toEqual([
      ["careful", 1],
      ["gambler", 2],
      ["flat", 3],
      ["out", null],
    ]);
    const byReturn = rankEntries([gambler, careful, flat], "return_percent", "smaller_drawdown");
    expect(byReturn[0]?.participantId).toBe("gambler");
  });

  it("breaks ties the way the admin chose", () => {
    const a = entry("a", { returnPercent: 5, maxDrawdownPercent: 3 }, true, 500);
    const b = entry("b", { returnPercent: 5, maxDrawdownPercent: 2 }, true, 900);
    expect(
      rankEntries([a, b], "return_percent", "smaller_drawdown").map((item) => item.participantId),
    ).toEqual(["b", "a"]);
    expect(
      rankEntries([a, b], "return_percent", "reached_first").map((item) => item.participantId),
    ).toEqual(["a", "b"]);
    expect(rankEntries([a, b], "return_percent", "shared_place").map((item) => item.rank)).toEqual([
      1, 1,
    ]);
  });
});

/* ------------------------------------------------------------------------ */

describe("behaviour report", () => {
  it("spots revenge trading and holding losers too long", () => {
    const state = account([
      { profit: -50, day: 0, hold: 1500, lots: 0.1 },
      { profit: -60, day: 0, hold: 1800, lots: 0.3 },
      { profit: 40, day: 0, hold: 300, lots: 0.5 },
      { profit: -70, day: 1, hold: 2000, lots: 0.2 },
      { profit: 30, day: 1, hold: 240, lots: 0.6 },
    ]);
    // Trades open 1,000 seconds apart. The first loss closes at 2,500 s and a
    // bigger trade (0.5 lots) opens at 3,000 s: one revenge trade in 3 losses.
    const report = buildBehaviourReport(state, []);
    const byKey = Object.fromEntries(report.findings.map((finding) => [finding.key, finding]));
    expect(byKey.holding_losers?.level).toBe("concern");
    expect(byKey.revenge_trading).toMatchObject({
      level: "concern",
      figures: { biggerTradesAfterLoss: 1 },
    });
    expect(byKey.shock_reaction?.level).toBe("not_enough_data");
    expect(report.disciplineScore).not.toBeNull();
  });

  it("notices trades left without a stop when a sudden move hits", () => {
    let state = openAccount(
      { ...rules, stopLossRequired: false, maxRiskPerTradePercent: null },
      at(0),
    );
    state = mustPlace(state, buy({ stopLoss: null }), 4000, 10, 0, {
      ...rules,
      stopLossRequired: false,
      maxRiskPerTradePercent: null,
    });
    const report = buildBehaviourReport(state, [
      { kind: "calm_range", startMinute: 0, endMinute: 30 },
      { kind: "crash", startMinute: 30, endMinute: 60 },
    ]);
    const shock = report.findings.find((finding) => finding.key === "shock_reaction");
    expect(shock?.level).toBe("concern");
    expect(shock?.figures.openTradesWithoutStop).toBe(1);
  });

  it("does not judge sudden moves the trader was never in", () => {
    // One trade, closed long before the crash starts at minute 600.
    const report = buildBehaviourReport(account([{ profit: -1, day: 0, hold: 60 }]), [
      { kind: "calm_range", startMinute: 0, endMinute: 600 },
      { kind: "crash", startMinute: 600, endMinute: 630 },
    ]);
    const shock = report.findings.find((finding) => finding.key === "shock_reaction");
    expect(shock?.level).toBe("not_enough_data");
    expect(shock?.summary).toBe("No trades were open during a sudden move.");
  });

  it("finds a clean record when every rule was kept", () => {
    const report = buildBehaviourReport(account([{ profit: 10, day: 0 }]), []);
    expect(report.findings.find((finding) => finding.key === "rule_discipline")?.level).toBe(
      "good",
    );
  });
});

/* ------------------------------------------------------------------------ */

describe("market clock", () => {
  const startsAt = new Date("2027-01-04T00:00:00Z"); // a Monday

  it("runs around the clock with one trading day per 24 hours", () => {
    const windows = buildWindows({
      startsAt,
      endsAt: new Date("2027-01-06T12:00:00Z"),
      hours: { mode: "always" },
    });
    expect(windows).toHaveLength(3);
    expect(totalMarketSeconds(windows)).toBe(2.5 * 86_400);
    const moment = momentAt(windows, Date.parse("2027-01-05T06:00:00Z"));
    expect(moment).toMatchObject({ open: true, day: 1, second: 86_400 + 6 * 3600, phase: "open" });
  });

  it("opens only in the admin's sessions, on the chosen weekdays", () => {
    const config = {
      startsAt,
      endsAt: new Date("2027-01-11T00:00:00Z"),
      hours: {
        mode: "sessions" as const,
        startMinuteUtc: 14 * 60,
        lengthMinutes: 120,
        weekdays: [1, 2, 3, 4, 5],
      },
    };
    expect(validateClock(config)).toEqual([]);
    const windows = buildWindows(config);
    expect(windows).toHaveLength(5);
    expect(totalMarketSeconds(windows)).toBe(5 * 7200);

    expect(momentAt(windows, Date.parse("2027-01-04T10:00:00Z")).phase).toBe("before_start");
    expect(momentAt(windows, Date.parse("2027-01-05T15:00:00Z"))).toMatchObject({
      open: true,
      day: 1,
      second: 7200 + 3600,
    });
    const overnight = momentAt(windows, Date.parse("2027-01-05T20:00:00Z"));
    expect(overnight).toMatchObject({ open: false, phase: "break", second: 14_400 });
    expect(overnight.nextOpensAt).toBe(Date.parse("2027-01-06T14:00:00Z"));
    expect(momentAt(windows, Date.parse("2027-01-09T15:00:00Z")).phase).toBe("ended");
    expect(wallTimeOf(windows, 7200 + 60)).toBe(Date.parse("2027-01-05T14:01:00Z"));
  });

  it("refuses hours that never open", () => {
    const problems = validateClock({
      startsAt,
      endsAt: new Date("2027-01-05T00:00:00Z"),
      hours: { mode: "sessions", startMinuteUtc: 60, lengthMinutes: 60, weekdays: [6] },
    });
    expect(problems).toEqual(["No market session falls between the start and the end."]);
  });
});
