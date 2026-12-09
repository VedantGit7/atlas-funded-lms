/**
 * The risk calculator (free tools, QA review 1 D4): how big a position can be
 * so that hitting the stop loses a chosen share of the account. Runs in the
 * browser; nothing is saved.
 */

export type RiskInputs = {
  accountSize: number;
  riskPercent: number;
  entryPrice: number;
  stopPrice: number;
  /** Optional: where the trade takes profit. */
  targetPrice: number | null;
  /** Money one unit makes per one point of price (1 for shares and spot). */
  pointValue: number;
  /** Optional: the most the account may lose in a day (a prop firm's rule). */
  dailyLossLimit: number | null;
};

export type RiskResult =
  | { ok: false; message: string }
  | {
      ok: true;
      direction: "long" | "short";
      riskAmount: number;
      stopDistance: number;
      positionSize: number;
      positionValue: number;
      rewardToRisk: number | null;
      potentialProfit: number | null;
      /** Losing trades in a row before the daily limit is reached. */
      lossesToDailyLimit: number | null;
    };

function positive(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

export function calculateRisk(inputs: RiskInputs): RiskResult {
  if (!positive(inputs.accountSize)) return { ok: false, message: "Enter your account size." };
  if (!positive(inputs.riskPercent) || inputs.riskPercent > 100) {
    return { ok: false, message: "Enter the risk per trade as a percent, like 1." };
  }
  if (!positive(inputs.entryPrice)) return { ok: false, message: "Enter your entry price." };
  if (!positive(inputs.stopPrice)) return { ok: false, message: "Enter your stop-loss price." };
  if (inputs.stopPrice === inputs.entryPrice) {
    return { ok: false, message: "The stop loss has to be away from the entry price." };
  }
  if (!positive(inputs.pointValue)) {
    return { ok: false, message: "Enter the value of one point, or 1 for shares." };
  }

  const direction = inputs.stopPrice < inputs.entryPrice ? "long" : "short";
  const stopDistance = Math.abs(inputs.entryPrice - inputs.stopPrice);
  const riskAmount = (inputs.accountSize * inputs.riskPercent) / 100;
  const positionSize = riskAmount / (stopDistance * inputs.pointValue);

  let rewardToRisk: number | null = null;
  let potentialProfit: number | null = null;
  if (inputs.targetPrice !== null) {
    if (!positive(inputs.targetPrice))
      return { ok: false, message: "Enter a target price above zero." };
    const rightSide =
      direction === "long"
        ? inputs.targetPrice > inputs.entryPrice
        : inputs.targetPrice < inputs.entryPrice;
    if (!rightSide) {
      return {
        ok: false,
        message:
          direction === "long"
            ? "For a long trade the target is above the entry."
            : "For a short trade the target is below the entry.",
      };
    }
    const targetDistance = Math.abs(inputs.targetPrice - inputs.entryPrice);
    rewardToRisk = targetDistance / stopDistance;
    potentialProfit = positionSize * targetDistance * inputs.pointValue;
  }

  let lossesToDailyLimit: number | null = null;
  if (inputs.dailyLossLimit !== null) {
    if (!positive(inputs.dailyLossLimit)) {
      return { ok: false, message: "Enter the daily loss limit as an amount above zero." };
    }
    lossesToDailyLimit = Math.floor(inputs.dailyLossLimit / riskAmount + 1e-9);
  }

  return {
    ok: true,
    direction,
    riskAmount,
    stopDistance,
    positionSize,
    positionValue: positionSize * inputs.entryPrice,
    rewardToRisk,
    potentialProfit,
    lossesToDailyLimit,
  };
}

/** A typed field: "" is "not given", anything else must be a number. */
export function readNumber(value: string): number | null {
  const trimmed = value.trim().replace(/,/g, "");
  if (trimmed === "") return null;
  const number = Number(trimmed);
  return Number.isFinite(number) ? number : Number.NaN;
}
