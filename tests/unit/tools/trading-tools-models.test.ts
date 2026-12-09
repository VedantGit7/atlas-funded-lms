import { describe, expect, it } from "vitest";
import {
  currentStreak,
  daysTickedIn,
  localDay,
  recentDays,
  shiftDay,
} from "../../../frontend/apps/web/src/features/tools/habit-model";
import {
  calculateRisk,
  readNumber,
  type RiskInputs,
} from "../../../frontend/apps/web/src/features/tools/risk-calculator-model";

// S1.10 / QA review 1 D4: the free trading tools.
const base: RiskInputs = {
  accountSize: 100000,
  riskPercent: 1,
  entryPrice: 100,
  stopPrice: 98,
  targetPrice: null,
  pointValue: 1,
  dailyLossLimit: null,
};

describe("risk calculator", () => {
  it("sizes a long position from the risk and the stop", () => {
    const result = calculateRisk({ ...base, targetPrice: 106, dailyLossLimit: 5000 });
    expect(result).toMatchObject({
      ok: true,
      direction: "long",
      riskAmount: 1000,
      stopDistance: 2,
      positionSize: 500,
      positionValue: 50000,
      rewardToRisk: 3,
      potentialProfit: 3000,
      lossesToDailyLimit: 5,
    });
  });

  it("sizes a short position and uses the point value", () => {
    const result = calculateRisk({
      ...base,
      entryPrice: 1.1,
      stopPrice: 1.105,
      pointValue: 100000,
    });
    expect(result.ok && result.direction).toBe("short");
    expect(result.ok && result.positionSize).toBeCloseTo(2, 6);
  });

  it("says when one loss breaks the daily limit", () => {
    const result = calculateRisk({ ...base, dailyLossLimit: 500 });
    expect(result.ok && result.lossesToDailyLimit).toBe(0);
  });

  it("explains what to fix", () => {
    expect(calculateRisk({ ...base, stopPrice: 100 })).toEqual({
      ok: false,
      message: "The stop loss has to be away from the entry price.",
    });
    expect(calculateRisk({ ...base, targetPrice: 95 })).toEqual({
      ok: false,
      message: "For a long trade the target is above the entry.",
    });
    expect(calculateRisk({ ...base, riskPercent: 0 }).ok).toBe(false);
    expect(calculateRisk({ ...base, accountSize: Number.NaN }).ok).toBe(false);
  });

  it("reads typed numbers", () => {
    expect(readNumber("")).toBeNull();
    expect(readNumber(" 1,00,000 ")).toBe(100000);
    expect(readNumber("abc")).toBeNaN();
  });
});

describe("habit days and streaks", () => {
  it("moves across months and years", () => {
    expect(shiftDay("2026-03-01", -1)).toBe("2026-02-28");
    expect(shiftDay("2026-12-31", 1)).toBe("2027-01-01");
    expect(recentDays("2026-12-09", 3)).toEqual(["2026-12-07", "2026-12-08", "2026-12-09"]);
    expect(localDay(new Date(2026, 0, 5, 23, 30))).toBe("2026-01-05");
  });

  it("keeps a streak alive until the day is over", () => {
    const today = "2026-12-09";
    expect(currentStreak(["2026-12-09", "2026-12-08", "2026-12-07"], today)).toBe(3);
    expect(currentStreak(["2026-12-08", "2026-12-07"], today)).toBe(2);
    expect(currentStreak(["2026-12-07"], today)).toBe(0);
    expect(currentStreak([], today)).toBe(0);
  });

  it("counts ticked days in a window", () => {
    expect(daysTickedIn(["2026-12-09", "2026-12-01", "2026-10-01"], "2026-12-09", 30)).toBe(2);
  });
});
