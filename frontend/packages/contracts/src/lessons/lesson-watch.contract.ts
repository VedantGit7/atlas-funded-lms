/**
 * Completing a lesson by watching it (owner, 9 Dec 2026).
 *
 * A video, audio or live-class recording lesson completes by itself once the
 * learner has played enough of it: the course's setting, 90% unless changed.
 * What counts is the seconds actually played, kept as merged [start, end)
 * ranges, so skipping to the end adds nothing and watching the same minute
 * twice counts once. Shared by the API (which decides) and the player (which
 * shows the bar), so both count the same way.
 */

export type WatchedRange = [number, number];

export const LESSON_WATCH_LIMITS = {
  /** Ranges kept per lesson; a learner who jumps around a lot keeps the widest. */
  maxStoredRanges: 200,
  /** Ranges one save may add. */
  maxRangesPerSave: 50,
  maxSeconds: 86_400,
  minPercent: 50,
  maxPercent: 100,
} as const;

export const DEFAULT_WATCH_COMPLETION_PERCENT = 90;

export type CourseLessonCompletionSettings = {
  /** Complete video, audio and live-class lessons by watching or joining. */
  autoComplete: boolean;
  /** How much must be played, in percent. */
  watchPercent: number;
};

export const DEFAULT_LESSON_COMPLETION_SETTINGS: CourseLessonCompletionSettings = {
  autoComplete: true,
  watchPercent: DEFAULT_WATCH_COMPLETION_PERCENT,
};

const FEATURES_TAG_KEY = "studioFeatures";
export const LESSON_COMPLETION_TAG_KEY = "lessonCompletion";

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** Clamp a stored or typed percent to 50–100, or the default when it isn't a number. */
export function normalizeWatchPercent(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return DEFAULT_WATCH_COMPLETION_PERCENT;
  }
  return Math.min(
    LESSON_WATCH_LIMITS.maxPercent,
    Math.max(LESSON_WATCH_LIMITS.minPercent, Math.round(value)),
  );
}

/** The course's setting from its tags (courses.metadata_json.tags). On at 90% when never saved. */
export function readLessonCompletionSettings(tags: unknown): CourseLessonCompletionSettings {
  const stored = asRecord(
    asRecord(asRecord(tags)?.[FEATURES_TAG_KEY])?.[LESSON_COMPLETION_TAG_KEY],
  );
  if (!stored) return { ...DEFAULT_LESSON_COMPLETION_SETTINGS };
  return {
    autoComplete:
      typeof stored["autoComplete"] === "boolean"
        ? stored["autoComplete"]
        : DEFAULT_LESSON_COMPLETION_SETTINGS.autoComplete,
    watchPercent: normalizeWatchPercent(stored["watchPercent"]),
  };
}

/** The course tags with this setting saved, keeping every other setting. */
export function mergeLessonCompletionIntoTags(
  tags: Record<string, unknown> | undefined,
  settings: CourseLessonCompletionSettings,
): Record<string, unknown> {
  const features = asRecord(tags?.[FEATURES_TAG_KEY]) ?? {};
  return {
    ...(tags ?? {}),
    [FEATURES_TAG_KEY]: {
      ...features,
      [LESSON_COMPLETION_TAG_KEY]: {
        autoComplete: settings.autoComplete,
        watchPercent: normalizeWatchPercent(settings.watchPercent),
      },
    },
  };
}

/**
 * Ranges sorted, clamped to [0, duration] and merged where they touch or
 * overlap (within a second, so the gaps between player reports don't split
 * them). Empty and backwards ranges are dropped. When there are too many, the
 * shortest gaps are closed first by keeping the longest ranges.
 */
export function normalizeWatchedRanges(
  ranges: ReadonlyArray<readonly [number, number]>,
  durationSeconds: number | null = null,
): WatchedRange[] {
  const limit =
    durationSeconds && durationSeconds > 0
      ? Math.min(durationSeconds, LESSON_WATCH_LIMITS.maxSeconds)
      : LESSON_WATCH_LIMITS.maxSeconds;
  const cleaned: WatchedRange[] = [];
  for (const range of ranges) {
    const start = Math.max(0, Math.min(limit, range[0]));
    const end = Math.max(0, Math.min(limit, range[1]));
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
    cleaned.push([start, end]);
  }
  cleaned.sort((a, b) => a[0] - b[0] || a[1] - b[1]);

  const merged: WatchedRange[] = [];
  for (const [start, end] of cleaned) {
    const last = merged[merged.length - 1];
    if (last && start <= last[1] + 1) {
      last[1] = Math.max(last[1], end);
    } else {
      merged.push([start, end]);
    }
  }

  const rounded = merged.map(
    ([start, end]): WatchedRange => [Math.floor(start * 10) / 10, Math.ceil(end * 10) / 10],
  );
  if (rounded.length <= LESSON_WATCH_LIMITS.maxStoredRanges) return rounded;
  return rounded
    .map((range, index) => ({ range, index }))
    .sort((a, b) => b.range[1] - b.range[0] - (a.range[1] - a.range[0]) || a.index - b.index)
    .slice(0, LESSON_WATCH_LIMITS.maxStoredRanges)
    .sort((a, b) => a.index - b.index)
    .map(({ range }) => range);
}

export function watchedSeconds(ranges: ReadonlyArray<readonly [number, number]>): number {
  return normalizeWatchedRanges(ranges).reduce((sum, [start, end]) => sum + (end - start), 0);
}

/** Whole percent of the media played, 0–100; 0 when the length isn't known. */
export function watchedPercent(
  ranges: ReadonlyArray<readonly [number, number]>,
  durationSeconds: number | null,
): number {
  if (!durationSeconds || durationSeconds <= 0) return 0;
  const seconds = watchedSeconds(normalizeWatchedRanges(ranges, durationSeconds));
  return Math.min(100, Math.floor((seconds / durationSeconds) * 100));
}

/** Where to start the player: the saved place, unless it's at the very end. */
export function resumeFromSeconds(
  positionSeconds: number | null,
  durationSeconds: number | null,
): number {
  if (!positionSeconds || positionSeconds < 5) return 0;
  if (durationSeconds && positionSeconds >= durationSeconds - 10) return 0;
  return Math.floor(positionSeconds);
}
