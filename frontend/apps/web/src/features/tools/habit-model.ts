/**
 * Days and streaks for the habit tracker (free tools, QA review 1 D4). Days
 * are the learner's own calendar days ("YYYY-MM-DD"), worked out in the
 * browser so "today" is their today.
 */

export function localDay(date: Date = new Date()): string {
  const year = String(date.getFullYear());
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** The day `offset` days from `day` (negative is earlier). */
export function shiftDay(day: string, offset: number): string {
  const [year, month, date] = day.split("-").map(Number);
  const shifted = new Date(year ?? 1970, (month ?? 1) - 1, (date ?? 1) + offset);
  return localDay(shifted);
}

/** The last `count` days, oldest first, ending today. */
export function recentDays(today: string, count: number): string[] {
  return Array.from({ length: count }, (_, index) => shiftDay(today, index - (count - 1)));
}

/**
 * Days in a row ticked, ending today, or ending yesterday when today isn't
 * ticked yet (the streak isn't lost until the day is over).
 */
export function currentStreak(checkedOn: readonly string[], today: string): number {
  const days = new Set(checkedOn);
  let cursor = days.has(today) ? today : shiftDay(today, -1);
  let streak = 0;
  while (days.has(cursor)) {
    streak += 1;
    cursor = shiftDay(cursor, -1);
  }
  return streak;
}

/** How many of the last `count` days were ticked. */
export function daysTickedIn(checkedOn: readonly string[], today: string, count: number): number {
  const window = new Set(recentDays(today, count));
  return checkedOn.filter((day) => window.has(day)).length;
}

export const SUGGESTED_HABITS = [
  "Wrote my trading plan before the session",
  "Set a stop loss on every trade",
  "Stayed within my risk per trade",
  "Journaled every trade",
  "Stopped at my daily loss limit",
] as const;
