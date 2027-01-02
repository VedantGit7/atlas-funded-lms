import { describe, expect, it } from "vitest";
import {
  MAX_GAP_SECONDS,
  checkDrillOrder,
  drillChecklist,
  drillContext,
  drillRules,
  nextMarketSecond,
} from "../../../backend/apps/api/src/server/drills/drill-engine";
import {
  DRILL_SCENARIO_KINDS,
  drillSettingsSchema,
  type DrillChecks,
} from "../../../backend/apps/api/src/server/drills/drills.schemas";
import { findLessonDrillGate } from "../../../backend/apps/api/src/server/drills/drill-completion";
import { SCENARIO_KINDS } from "../../../backend/apps/api/src/server/trading-competitions/engine/simulated-market";
import {
  openAccount,
  placeOrder,
} from "../../../backend/apps/api/src/server/trading-competitions/engine/trading-engine";

/** Trading drills on lessons (competitor plan #13). */

const settings = drillSettingsSchema.parse({
  title: "Buy with a stop",
  task: "Open a buy with a tight stop loss.",
  market: { scenario: "normal", minutes: 10, speed: 10 },
  account: {},
  checks: { side: "buy", maxStopDistance: 5, maxRiskPercent: 1 },
});

const checks: DrillChecks = settings.checks;

describe("drill settings", () => {
  it("lists the same market scenarios as the engine", () => {
    expect([...DRILL_SCENARIO_KINDS].sort()).toEqual([...SCENARIO_KINDS].sort());
  });

  it("fills in defaults and refuses a smallest stop above the largest", () => {
    expect(settings.goal).toBe("place_order");
    expect(settings.passCompletesLesson).toBe(true);
    expect(settings.account.startingBalance).toBe(10_000);
    expect(settings.checks.stopLossRequired).toBe(true);
    const bad = drillSettingsSchema.safeParse({
      ...settings,
      checks: { ...settings.checks, minStopDistance: 8, maxStopDistance: 5 },
    });
    expect(bad.success).toBe(false);
  });
});

describe("drill order checks", () => {
  it("passes an order that meets every check", () => {
    const result = checkDrillOrder(
      checks,
      { side: "buy", lots: 0.2, entryPrice: 2350, stopLoss: 2345, takeProfit: null },
      10_000,
    );
    // Risk: $5 x 100 oz x 0.2 lots = $100 = 1% of $10,000.
    expect(result.passed).toBe(true);
    expect(result.results.map((entry) => entry.key)).toEqual([
      "side",
      "stop_loss",
      "stop_distance",
      "risk",
    ]);
  });

  it("explains each missed check", () => {
    const result = checkDrillOrder(
      checks,
      { side: "sell", lots: 1, entryPrice: 2350, stopLoss: 2360, takeProfit: null },
      10_000,
    );
    expect(result.passed).toBe(false);
    const missed = Object.fromEntries(
      result.results.filter((r) => !r.passed).map((r) => [r.key, r.detail]),
    );
    expect(missed["side"]).toBe("You opened a sell.");
    expect(missed["stop_distance"]).toBe("Your stop was $10.00 from the price.");
    expect(missed["risk"]).toBe("You risked $1000.00, 10.00% of your balance.");
  });

  it("fails risk and distance without a stop", () => {
    const result = checkDrillOrder(
      checks,
      { side: "buy", lots: 0.1, entryPrice: 2350, stopLoss: null, takeProfit: null },
      10_000,
    );
    expect(result.results.filter((r) => !r.passed).map((r) => r.key)).toEqual([
      "stop_loss",
      "stop_distance",
      "risk",
    ]);
  });

  it("checks reward to risk and size", () => {
    const rr = drillSettingsSchema.parse({
      ...settings,
      checks: { side: "any", stopLossRequired: true, minRewardRisk: 2, minLots: 0.1, maxLots: 0.5 },
    }).checks;
    expect(
      checkDrillOrder(
        rr,
        { side: "sell", lots: 0.1, entryPrice: 2350, stopLoss: 2354, takeProfit: 2342 },
        10_000,
      ).passed,
    ).toBe(true);
    const short = checkDrillOrder(
      rr,
      { side: "sell", lots: 0.6, entryPrice: 2350, stopLoss: 2354, takeProfit: 2346 },
      10_000,
    );
    expect(short.results.filter((r) => !r.passed).map((r) => r.key)).toEqual([
      "reward_risk",
      "size",
    ]);
  });

  it("describes the checks in plain words", () => {
    expect(drillChecklist(checks)).toEqual([
      "Open a buy",
      "Set a stop loss",
      "Stop loss no more than $5.00 from the price",
      "Risk no more than 1% of your balance",
    ]);
  });
});

describe("drill market", () => {
  it("only moves while the drill is open", () => {
    const lastSeenAt = new Date("2027-01-03T10:00:00Z");
    const base = { marketSecond: 100, lastSeenAt, speed: 10, totalSeconds: 600 };
    expect(nextMarketSecond({ ...base, now: new Date("2027-01-03T10:00:01.5Z") })).toBe(115);
    // Away for an hour: at most the gap limit counts.
    expect(nextMarketSecond({ ...base, now: new Date("2027-01-03T11:00:00Z") })).toBe(
      100 + MAX_GAP_SECONDS * 10,
    );
    expect(
      nextMarketSecond({ ...base, marketSecond: 590, now: new Date("2027-01-03T10:00:05Z") }),
    ).toBe(600);
    expect(nextMarketSecond({ ...base, now: new Date("2027-01-03T09:59:00Z") })).toBe(100);
  });

  it("builds the same market from the same seed, and fills orders from it", () => {
    const a = drillContext(settings, "seed-one");
    const b = drillContext(settings, "seed-one");
    expect(a.market.totalSeconds).toBe(600);
    expect(a.market.midAt(300)).toBe(b.market.midAt(300));
    const rules = drillRules(settings);
    expect(rules.stopLossRequired).toBe(false);
    expect(rules.dailyLossPercent).toBeNull();
    const account = openAccount(rules, { second: 0, day: 0 });
    const result = placeOrder(
      account,
      rules,
      { side: "buy", lots: 0.1, stopLoss: null, takeProfit: null, note: null },
      { bid: 2349.85, ask: 2350.15 },
      { second: 0, day: 0 },
    );
    expect(result.ok).toBe(true);
    expect(result.state.positions[0]?.entryPrice).toBe(2350.15);
  });
});

describe("a drill that completes its lesson", () => {
  const lessonId = "5a0d6c36-6d3a-4c5e-9d3e-0a4b7a6f1c01";
  const membershipId = "8f1d2b6a-3c4e-4f5a-8b6c-7d8e9f0a1b02";
  const txWith = (rows: unknown[]) =>
    ({ $queryRaw: () => Promise.resolve(rows) }) as unknown as Parameters<
      typeof findLessonDrillGate
    >[0];
  const stored = (extra: Record<string, unknown> = {}) => ({
    title: "Buy with a stop",
    task: "Open a buy with a tight stop loss.",
    market: {},
    account: {},
    checks: {},
    ...extra,
  });

  it("waits for a pass when the drill is on and completes the lesson", async () => {
    await expect(
      findLessonDrillGate(txWith([{ is_enabled: true, settings_json: stored(), passed: false }]), {
        lessonId,
        membershipId,
      }),
    ).resolves.toEqual({ required: true, passed: false });
    await expect(
      findLessonDrillGate(txWith([{ is_enabled: true, settings_json: stored(), passed: true }]), {
        lessonId,
        membershipId,
      }),
    ).resolves.toEqual({ required: true, passed: true });
  });

  it("leaves the lesson alone for practice drills, drills that are off and no drill", async () => {
    const none = { required: false, passed: false };
    await expect(
      findLessonDrillGate(
        txWith([
          {
            is_enabled: true,
            settings_json: stored({ passCompletesLesson: false }),
            passed: false,
          },
        ]),
        { lessonId, membershipId },
      ),
    ).resolves.toEqual(none);
    await expect(
      findLessonDrillGate(txWith([{ is_enabled: false, settings_json: stored(), passed: false }]), {
        lessonId,
        membershipId,
      }),
    ).resolves.toEqual(none);
    await expect(findLessonDrillGate(txWith([]), { lessonId, membershipId })).resolves.toEqual(
      none,
    );
  });
});
