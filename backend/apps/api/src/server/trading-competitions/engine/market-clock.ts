/**
 * The competition's market hours: when the simulated market is open, and how
 * real time maps to market seconds (the simulated market's own time).
 *
 * The admin picks "around the clock" or daily sessions (for example two hours
 * each evening, optionally on weekdays only). The market only moves while a
 * session is open; each session, or each 24 hours when open around the clock,
 * is one trading day for daily limits and reports.
 */

export type MarketHours =
  | { mode: "always" }
  | {
      mode: "sessions";
      /** Session start, in minutes after midnight UTC. */
      startMinuteUtc: number;
      lengthMinutes: number;
      /** 0 = Sunday … 6 = Saturday. Empty means every day. */
      weekdays: number[];
    };

export type ClockConfig = {
  startsAt: Date;
  endsAt: Date;
  hours: MarketHours;
};

export type MarketWindow = {
  /** Wall-clock start and end, in milliseconds. */
  opensAt: number;
  closesAt: number;
  /** Market seconds elapsed before this window opens. */
  offset: number;
  /** The trading day this window belongs to. */
  day: number;
};

export type MarketMoment = {
  open: boolean;
  /** Market seconds elapsed (frozen while the market is closed). */
  second: number;
  day: number;
  /** Before the first session, during breaks, and after the end. */
  phase: "before_start" | "open" | "break" | "ended";
  nextOpensAt: number | null;
  closesAt: number | null;
};

const MINUTE = 60_000;
const DAY = 86_400_000;

export function validateClock(config: ClockConfig): string[] {
  const problems: string[] = [];
  const start = config.startsAt.getTime();
  const end = config.endsAt.getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end))
    problems.push("Enter a start and an end time.");
  else if (end <= start) problems.push("The competition must end after it starts.");
  else if (end - start > 62 * DAY) problems.push("A competition can run for at most 62 days.");
  if (config.hours.mode === "sessions") {
    const { startMinuteUtc, lengthMinutes, weekdays } = config.hours;
    if (!(startMinuteUtc >= 0 && startMinuteUtc < 1440))
      problems.push("The session start time is not valid.");
    if (!(lengthMinutes >= 15 && lengthMinutes <= 1440)) {
      problems.push("A session must last between 15 minutes and 24 hours.");
    }
    if (weekdays.some((day) => !Number.isInteger(day) || day < 0 || day > 6))
      problems.push("Unknown weekday.");
  }
  if (problems.length === 0 && buildWindows(config).length === 0) {
    problems.push("No market session falls between the start and the end.");
  }
  return problems;
}

/** Every open window between the start and the end, in order. */
export function buildWindows(config: ClockConfig): MarketWindow[] {
  const start = config.startsAt.getTime();
  const end = config.endsAt.getTime();
  if (!(end > start)) return [];
  const hours = config.hours;
  if (hours.mode === "always") {
    // One trading day per 24 hours from the start.
    const windows: MarketWindow[] = [];
    for (let opensAt = start, day = 0; opensAt < end; opensAt += DAY, day += 1) {
      const closesAt = Math.min(end, opensAt + DAY);
      windows.push({ opensAt, closesAt, offset: (opensAt - start) / 1000, day });
    }
    return windows;
  }
  const windows: MarketWindow[] = [];
  const firstMidnight = Math.floor(start / DAY) * DAY - DAY;
  let offset = 0;
  for (let midnight = firstMidnight; midnight < end; midnight += DAY) {
    const weekday = new Date(midnight).getUTCDay();
    if (hours.weekdays.length > 0 && !hours.weekdays.includes(weekday)) continue;
    const opensAt = Math.max(start, midnight + hours.startMinuteUtc * MINUTE);
    const closesAt = Math.min(
      end,
      midnight + (hours.startMinuteUtc + hours.lengthMinutes) * MINUTE,
    );
    if (closesAt <= opensAt) continue;
    windows.push({ opensAt, closesAt, offset, day: windows.length });
    offset += Math.floor((closesAt - opensAt) / 1000);
  }
  return windows;
}

/** Total market seconds across the whole competition. */
export function totalMarketSeconds(windows: MarketWindow[]): number {
  const last = windows.at(-1);
  return last ? last.offset + Math.floor((last.closesAt - last.opensAt) / 1000) : 0;
}

/** Where the market is at a wall-clock time. */
export function momentAt(windows: MarketWindow[], wallMs: number): MarketMoment {
  const first = windows[0];
  const last = windows.at(-1);
  if (!first || !last) {
    return { open: false, second: 0, day: 0, phase: "ended", nextOpensAt: null, closesAt: null };
  }
  if (wallMs < first.opensAt) {
    return {
      open: false,
      second: 0,
      day: 0,
      phase: "before_start",
      nextOpensAt: first.opensAt,
      closesAt: null,
    };
  }
  for (let index = 0; index < windows.length; index += 1) {
    const window = windows[index];
    if (!window) continue;
    if (wallMs >= window.opensAt && wallMs < window.closesAt) {
      return {
        open: true,
        second: window.offset + Math.floor((wallMs - window.opensAt) / 1000),
        day: window.day,
        phase: "open",
        nextOpensAt: null,
        closesAt: window.closesAt,
      };
    }
    const next = windows[index + 1];
    if (next && wallMs >= window.closesAt && wallMs < next.opensAt) {
      return {
        open: false,
        second: next.offset,
        day: window.day,
        phase: "break",
        nextOpensAt: next.opensAt,
        closesAt: null,
      };
    }
  }
  return {
    open: false,
    second: totalMarketSeconds(windows),
    day: last.day,
    phase: "ended",
    nextOpensAt: null,
    closesAt: null,
  };
}

/** The wall-clock time of a market second (for chart labels and replays). */
export function wallTimeOf(windows: MarketWindow[], second: number): number | null {
  for (const window of windows) {
    const length = Math.floor((window.closesAt - window.opensAt) / 1000);
    if (second >= window.offset && second <= window.offset + length) {
      return window.opensAt + (second - window.offset) * 1000;
    }
  }
  return null;
}
