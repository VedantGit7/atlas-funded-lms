import { formatNumber } from "../../../lib/format/academy-format";
import { lots, virtualMoney } from "../competition-format";
import type { LearnerCompetitionDetail } from "../competition-types";

type Rules = LearnerCompetitionDetail["rules"];

/** What happens when a loss limit is reached, in the learner's words. */
const WHEN_REACHED: Record<Rules["dailyLossAction"], string> = {
  pause_day: "trading pauses until the next day",
  remove_from_ranking: "you leave the ranking but can keep practising",
  disqualify: "you are disqualified",
};
type Qualification = LearnerCompetitionDetail["qualification"];
type MarketHours = LearnerCompetitionDetail["marketHours"];

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function count(value: number, one: string, many: string): string {
  return `${formatNumber(value)} ${value === 1 ? one : many}`;
}

/** The trading rules in plain words, only the ones switched on. */
export function ruleLines(rules: Rules): string[] {
  const lines: string[] = [];
  lines.push(`Leverage 1:${formatNumber(rules.leverage)}. Each lot is 100 ounces of gold.`);
  if (rules.commissionPerLot > 0) {
    lines.push(`Commission of ${virtualMoney(rules.commissionPerLot)} per lot, per trade.`);
  }
  if (rules.stopLossRequired || rules.maxRiskPerTradePercent !== null) {
    lines.push("Every trade needs a stop loss.");
  }
  if (rules.takeProfitRequired) lines.push("Every trade needs a take profit.");
  if (rules.maxRiskPerTradePercent !== null) {
    lines.push(
      `Risk at most ${formatNumber(rules.maxRiskPerTradePercent)}% of your equity on one trade (measured to your stop loss).`,
    );
  }
  if (rules.maxLotsPerTrade !== null) {
    lines.push(`At most ${lots(rules.maxLotsPerTrade)} lots per trade.`);
  }
  if (rules.maxTotalLots !== null) {
    lines.push(`At most ${lots(rules.maxTotalLots)} lots open at once.`);
  }
  if (rules.maxOpenPositions !== null) {
    lines.push(`At most ${count(rules.maxOpenPositions, "open trade", "open trades")} at a time.`);
  }
  if (rules.maxTradesPerDay !== null) {
    lines.push(`At most ${count(rules.maxTradesPerDay, "trade", "trades")} a day.`);
  }
  if (rules.maxOrdersPerMinute !== null) {
    lines.push(`At most ${count(rules.maxOrdersPerMinute, "order", "orders")} a minute.`);
  }
  if (rules.minHoldSeconds !== null) {
    lines.push(`Hold each trade at least ${count(rules.minHoldSeconds, "second", "seconds")}.`);
  }
  if (!rules.allowHedging) lines.push("No buying and selling at the same time (no hedging).");
  if (!rules.holdThroughBreaks) lines.push("Open trades are closed when the market takes a break.");
  if (rules.noteRequired) lines.push("Write a short reason for every trade.");
  if (rules.dailyLossPercent !== null) {
    lines.push(
      `Daily loss limit ${formatNumber(rules.dailyLossPercent)}% of the day's starting equity. If you reach it, ${WHEN_REACHED[rules.dailyLossAction]}.`,
    );
  }
  if (rules.overallLossPercent !== null) {
    lines.push(
      `Overall loss limit ${formatNumber(rules.overallLossPercent)}% (${rules.overallLossMode === "trailing" ? "trailing from your highest equity" : "from your starting balance"}). If you reach it, ${WHEN_REACHED[rules.overallLossAction]}.`,
    );
  }
  lines.push(
    `If your equity falls to ${formatNumber(rules.stopOutLevelPercent)}% of the margin in use, your trades are closed.`,
  );
  return lines;
}

export function qualificationLines(qualification: Qualification): string[] {
  const lines: string[] = [];
  if (qualification.minTradingDays !== null) {
    lines.push(`Trade on at least ${count(qualification.minTradingDays, "day", "days")}.`);
  }
  if (qualification.minClosedTrades !== null) {
    lines.push(`Close at least ${count(qualification.minClosedTrades, "trade", "trades")}.`);
  }
  if (qualification.finishAboveStart) lines.push("Finish above your starting balance.");
  if (qualification.consistencyCapPercent !== null) {
    lines.push(
      `No single day can bring more than ${formatNumber(qualification.consistencyCapPercent)}% of your total profit.`,
    );
  }
  if (qualification.countedTradesLimit !== null) {
    lines.push(
      `Only your first ${count(qualification.countedTradesLimit, "trade", "trades")} count.`,
    );
  }
  return lines;
}

function minuteOfDay(minute: number): string {
  const hours = Math.floor(minute / 60);
  const minutes = minute % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

export function marketHoursLine(hours: MarketHours): string {
  if (hours.mode === "always") return "The market is open the whole time.";
  const end = (hours.startMinuteUtc + hours.lengthMinutes) % 1440;
  const days = hours.weekdays.length
    ? hours.weekdays.map((day) => WEEKDAYS[day] ?? "").join(", ")
    : "every day";
  return `Open ${minuteOfDay(hours.startMinuteUtc)} to ${minuteOfDay(end)} UTC, ${days}.`;
}
