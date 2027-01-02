import { formatDateTime, formatNumber } from "../../lib/format/academy-format";
import { formatMoneyMinor } from "../../lib/format/academy-settings";
import type {
  AwardKey,
  ClosedTrade,
  Eligibility,
  LearnerCompetitionSummary,
} from "./competition-types";

/**
 * Words and numbers for trading competitions, shared by the admin and learner
 * screens. It is an educational competition run by the academy: copy never
 * calls it a game, and the money in it is always virtual.
 */

type Status = LearnerCompetitionSummary["status"];
type ParticipantStatus = NonNullable<LearnerCompetitionSummary["myEntry"]>["status"];
type EntryType = LearnerCompetitionSummary["entryType"];

export const STATUS_LABELS: Record<Status, string> = {
  draft: "Draft",
  scheduled: "Scheduled",
  live: "Live",
  review: "Results in review",
  final: "Results confirmed",
  cancelled: "Cancelled",
};

/** Token classes for a status chip, learner palette. */
export const STATUS_TONE: Record<Status, string> = {
  draft: "bg-muted text-muted-foreground",
  scheduled: "bg-primary/10 text-primary",
  live: "bg-success/15 text-success-text",
  review: "bg-warning/15 text-warning-text",
  final: "bg-foreground/10 text-foreground",
  cancelled: "bg-destructive/10 text-destructive-text",
};

/** Same meaning, admin palette. */
export const ADMIN_STATUS_TONE: Record<Status, string> = {
  draft: "bg-[var(--admin-surface-high)] text-[var(--admin-on-surface-variant)]",
  scheduled:
    "bg-[color-mix(in_srgb,var(--admin-primary)_14%,transparent)] text-[var(--admin-primary)]",
  live: "bg-[color-mix(in_srgb,var(--admin-success)_16%,transparent)] text-[var(--admin-success)]",
  review:
    "bg-[color-mix(in_srgb,var(--admin-warning)_18%,transparent)] text-[var(--admin-warning)]",
  final: "bg-[var(--admin-surface-high)] text-[var(--admin-on-surface)]",
  cancelled:
    "bg-[color-mix(in_srgb,var(--admin-danger)_14%,transparent)] text-[var(--admin-danger)]",
};

export const ENTRY_LABELS: Record<EntryType, string> = {
  free: "Free",
  included: "Included with a course or plan",
  paid: "Paid entry",
};

export const PARTICIPANT_STATUS_LABELS: Record<ParticipantStatus, string> = {
  registered: "Registered",
  active: "Trading",
  paused_for_day: "Paused for today",
  removed_from_ranking: "Removed from ranking",
  disqualified: "Disqualified",
  withdrawn: "Withdrawn",
};

export const RANKING_LABELS = {
  risk_adjusted: "Risk-adjusted score",
  return_over_drawdown: "Return over drawdown",
  return_percent: "Return %",
  profit: "Profit",
  final_equity: "Final equity",
  closed_profit: "Closed profit",
  sharpe: "Sharpe ratio",
  sortino: "Sortino ratio",
  judged: "Mentor score",
} as const;

export const RANKING_EXPLAINERS: Record<keyof typeof RANKING_LABELS, string> = {
  risk_adjusted:
    "Return, drawdown, consistency and rule discipline together. Careful trading beats lucky trading.",
  return_over_drawdown:
    "Return divided by the deepest fall from a high. Big wins with big falls score lower.",
  return_percent: "The percentage gained on the starting balance.",
  profit: "Virtual profit in dollars.",
  final_equity: "What the account is worth at the end, open trades included.",
  closed_profit: "Profit from closed trades only.",
  sharpe: "Return for each unit of daily ups and downs.",
  sortino: "Like Sharpe, but only losing days count against you.",
  judged: "The academy's mentors score each trader's process and journal.",
};

export const TIE_BREAK_LABELS = {
  smaller_drawdown: "Smaller drawdown places higher",
  reached_first: "Whoever reached the score first places higher",
  shared_place: "Tied traders share the place",
} as const;

export const LOSS_ACTION_LABELS = {
  pause_day: "Pause trading until the next day",
  remove_from_ranking: "Remove from the ranking",
  disqualify: "Disqualify",
} as const;

export const SCENARIO_LABELS = {
  normal: "Normal",
  calm_range: "Calm range",
  uptrend: "Uptrend",
  downtrend: "Downtrend",
  choppy: "Choppy",
  crash: "Sharp fall",
  spike: "Sharp spike",
  gap_up: "Gap up",
  gap_down: "Gap down",
  slow_grind: "Slow grind",
} as const;

export const AWARD_LABELS: Record<AwardKey, string> = {
  podium: "Podium",
  merit: "Merit",
  best_risk_manager: "Best risk manager",
  most_consistent: "Most consistent",
  best_journal: "Best trade journal",
  most_improved: "Most improved",
  rule_perfect: "Followed every rule",
  participation: "Participation",
  team_podium: "Team podium",
};

export const TEAM_RANKING_LABELS: Record<"average_score" | "average_discipline", string> = {
  average_score: "Average score",
  average_discipline: "Average discipline score",
};

export const CLOSE_REASON_LABELS: Record<ClosedTrade["reason"], string> = {
  manual: "Closed by you",
  stop_loss: "Stop loss",
  take_profit: "Take profit",
  daily_loss_limit: "Daily loss limit",
  overall_loss_limit: "Overall loss limit",
  stop_out: "Margin stop-out",
  market_break: "Market break",
  competition_end: "Competition ended",
};

export const FINDING_LABELS = {
  revenge_trading: "Revenge trading",
  overtrading: "Overtrading",
  holding_losers: "Holding losing trades",
  moving_stops: "Moving stop losses",
  risk_consistency: "Risk consistency",
  rule_discipline: "Rule discipline",
  shock_reaction: "Reaction to sharp moves",
} as const;

export const FINDING_LEVEL_LABELS = {
  good: "Good",
  watch: "Watch",
  concern: "Needs work",
  not_enough_data: "Not enough trades yet",
} as const;

export const FINDING_LEVEL_TONE = {
  good: "bg-success/15 text-success-text",
  watch: "bg-warning/15 text-warning-text",
  concern: "bg-destructive/10 text-destructive-text",
  not_enough_data: "bg-muted text-muted-foreground",
} as const;

/** Same meaning, admin palette. */
export const ADMIN_FINDING_LEVEL_TONE = {
  good: "bg-[color-mix(in_srgb,var(--admin-success)_16%,transparent)] text-[var(--admin-success)]",
  watch: "bg-[color-mix(in_srgb,var(--admin-warning)_18%,transparent)] text-[var(--admin-warning)]",
  concern: "bg-[color-mix(in_srgb,var(--admin-danger)_14%,transparent)] text-[var(--admin-danger)]",
  not_enough_data: "bg-[var(--admin-surface-high)] text-[var(--admin-on-surface-variant)]",
} as const;

export const ELIGIBILITY_MESSAGES: Record<Eligibility, string> = {
  can_join: "Registration is open.",
  joined: "You're in this competition.",
  not_open_yet: "Registration hasn't opened yet.",
  registration_closed: "Registration has closed.",
  full: "This competition is full.",
  needs_course_or_plan: "Included with a course or plan you don't have yet.",
  needs_purchase: "Pay the entry fee to join.",
  payment_pending: "We're confirming your payment. Your entry appears as soon as it's done.",
  ended: "This competition has ended.",
};

/** Virtual dollars. Gold is priced in US dollars, so the account is too. */
export function virtualMoney(amount: number, signed = false): string {
  const text = formatNumber(Math.abs(amount), {
    style: "currency",
    currency: "USD",
    currencyDisplay: "narrowSymbol",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (amount < 0) return `-${text}`;
  return signed && amount > 0 ? `+${text}` : text;
}

export function signedPercent(value: number | null, digits = 2): string {
  if (value === null) return "-";
  const text = `${formatNumber(Math.abs(value), { maximumFractionDigits: digits, minimumFractionDigits: digits })}%`;
  if (value > 0) return `+${text}`;
  return value < 0 ? `-${text}` : text;
}

export function plainPercent(value: number | null, digits = 1): string {
  if (value === null) return "-";
  return `${formatNumber(value, { maximumFractionDigits: digits, minimumFractionDigits: digits })}%`;
}

/** A gold price, two decimals. */
export function price(value: number | null): string {
  if (value === null) return "-";
  return formatNumber(value, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function lots(value: number): string {
  return formatNumber(value, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Tailwind token class for a profit or loss figure. */
export function profitTone(value: number | null): string {
  if (value === null || value === 0) return "text-foreground";
  return value > 0 ? "text-success-text" : "text-destructive-text";
}

export function entryPrice(summary: {
  entryType: EntryType;
  priceCents: number | null;
  currency: string | null;
}): string {
  if (summary.entryType === "free") return "Free";
  if (summary.entryType === "included") return "Included";
  return summary.priceCents === null
    ? "Paid"
    : formatMoneyMinor(summary.priceCents, summary.currency);
}

export function dateRange(startsAt: string, endsAt: string): string {
  const options: Intl.DateTimeFormatOptions = {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  };
  return `${formatDateTime(startsAt, options)} to ${formatDateTime(endsAt, options)}`;
}

/** "2d 4h", "3h 20m", "45s": time left until a moment. */
export function timeLeft(untilMs: number, nowMs: number): string {
  const seconds = Math.max(0, Math.round((untilMs - nowMs) / 1000));
  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor((seconds % 86_400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (days > 0) return `${String(days)}d ${String(hours)}h`;
  if (hours > 0) return `${String(hours)}h ${String(minutes)}m`;
  if (minutes > 0) return `${String(minutes)}m ${String(seconds % 60)}s`;
  return `${String(seconds)}s`;
}

/** "1h 5m", "42m", "under 1m": how long a trade stayed open, from market minutes. */
export function holdTime(minutes: number | null): string {
  if (minutes === null) return "-";
  if (minutes < 1) return "under 1m";
  const whole = Math.round(minutes);
  const days = Math.floor(whole / 1440);
  const hours = Math.floor((whole % 1440) / 60);
  const rest = whole % 60;
  if (days > 0) return `${String(days)}d ${String(hours)}h`;
  if (hours > 0) return `${String(hours)}h ${String(rest)}m`;
  return `${String(rest)}m`;
}

/** A money figure that may be missing, for tables and stats. */
export function maybeMoney(amount: number | null, signed = false): string {
  return amount === null ? "-" : virtualMoney(amount, signed);
}

export function awardTitle(key: AwardKey, place: number | null): string {
  if ((key === "podium" || key === "merit") && place !== null) {
    return `${ordinal(place)} place`;
  }
  if (key === "team_podium" && place !== null) return `${ordinal(place)} place team`;
  return AWARD_LABELS[key];
}

export function ordinal(place: number): string {
  const tens = place % 100;
  if (tens >= 11 && tens <= 13) return `${String(place)}th`;
  const suffix = { 1: "st", 2: "nd", 3: "rd" }[place % 10] ?? "th";
  return `${String(place)}${suffix}`;
}
