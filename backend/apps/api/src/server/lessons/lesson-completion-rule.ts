import type { TenantTx } from "@atlas/db";
import { AtlasHttpError } from "@atlas/core/http/errors";
import { readTenantDefaultTimezone } from "../tenant-settings/tenant-settings.service";
import { liveClassPhase, readStoredLiveClass, type LiveClassPhase } from "./live-class.contract";
import {
  LESSON_WATCH_LIMITS,
  normalizeWatchedRanges,
  readLessonCompletionSettings,
  watchedPercent,
  type WatchedRange,
} from "./lesson-watch.contract";
import { resolveLessonType } from "./lessons.repository";

/**
 * How a lesson completes (owner, 9 Dec 2026):
 *
 * - watch: a YouTube or Vimeo video, or an audio file, completes by itself
 *   once the course's share of it (90% unless changed) has been played.
 * - live: a live class completes when the learner joined it from the lesson
 *   while it was on (the tick lands once the class is over), or by playing
 *   enough of a YouTube or Vimeo recording afterwards.
 * - manual: everything else, and every lesson when the course turns this off,
 *   keeps "Mark complete". Quizzes and assignments have their own rule
 *   (quiz-lessons.ts) and never reach this one.
 *
 * Until the player has reported the media's length the share can't be
 * worked out, so "Mark complete" still works: a video that can't load (a
 * private or removed video, a blocked player) never traps the learner.
 */
export type LessonCompletionRule =
  | { kind: "manual" }
  | { kind: "watch"; requiredPct: number }
  | {
      kind: "live";
      requiredPct: number;
      phase: LiveClassPhase;
      /** The recording is a YouTube or Vimeo video the player can follow. */
      recordingTrackable: boolean;
    };

export type StoredMediaProgress = {
  watched: WatchedRange[];
  durationSeconds: number | null;
  joinedLiveAt: string | null;
};

const TRACKABLE_HOST = /(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com|vimeo\.com)$/i;

/** A YouTube or Vimeo address, which the lesson player can follow. */
export function isTrackableVideoUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url.trim());
    return (
      (parsed.protocol === "https:" || parsed.protocol === "http:") &&
      TRACKABLE_HOST.test(parsed.hostname)
    );
  } catch {
    return false;
  }
}

export function lessonCompletionRule(args: {
  contentJson: unknown;
  videoProvider: string | null;
  videoUrl: string | null;
  courseTags: unknown;
  academyTimeZone: string;
  now: number;
}): LessonCompletionRule {
  const settings = readLessonCompletionSettings(args.courseTags);
  if (!settings.autoComplete) return { kind: "manual" };

  const type = resolveLessonType({
    contentJson: args.contentJson,
    videoUrl: args.videoUrl,
    videoProvider: args.videoProvider,
  });

  if (type === "audio") return { kind: "watch", requiredPct: settings.watchPercent };

  if (type === "video") {
    return (args.videoProvider === "youtube" || args.videoProvider === "vimeo") &&
      isTrackableVideoUrl(args.videoUrl)
      ? { kind: "watch", requiredPct: settings.watchPercent }
      : { kind: "manual" };
  }

  if (type === "live") {
    const stored =
      args.contentJson && typeof args.contentJson === "object" && !Array.isArray(args.contentJson)
        ? (args.contentJson as Record<string, unknown>)["live"]
        : null;
    const live = readStoredLiveClass(stored, args.academyTimeZone);
    if (!live) return { kind: "manual" };
    const phase = liveClassPhase(live, args.now);
    if (phase === "unscheduled") return { kind: "manual" };
    return {
      kind: "live",
      requiredPct: settings.watchPercent,
      phase,
      recordingTrackable: isTrackableVideoUrl(live.recordingUrl),
    };
  }

  return { kind: "manual" };
}

/** The course's tags and, for a live class, the academy's time zone. */
export async function loadLessonCompletionRule(
  tx: TenantTx,
  lesson: {
    courseId: string;
    contentJson: unknown;
    videoProvider: string | null;
    videoUrl: string | null;
  },
  now: number = Date.now(),
): Promise<LessonCompletionRule> {
  const type = resolveLessonType({
    contentJson: lesson.contentJson,
    videoUrl: lesson.videoUrl,
    videoProvider: lesson.videoProvider,
  });
  // Only these can complete by watching or joining: every other lesson skips
  // the course read.
  const candidate =
    type === "audio" ||
    type === "live" ||
    (type === "video" && (lesson.videoProvider === "youtube" || lesson.videoProvider === "vimeo"));
  if (!candidate) return { kind: "manual" };

  const rows = await tx.$queryRaw<Array<{ metadata_json: unknown }>>`
    select metadata_json
    from courses
    where id = ${lesson.courseId}::uuid
    limit 1
  `;
  const metadata = rows[0]?.metadata_json;
  const courseTags =
    metadata && typeof metadata === "object" && !Array.isArray(metadata)
      ? (metadata as Record<string, unknown>)["tags"]
      : null;
  return lessonCompletionRule({
    contentJson: lesson.contentJson,
    videoProvider: lesson.videoProvider,
    videoUrl: lesson.videoUrl,
    courseTags,
    academyTimeZone: type === "live" ? await readTenantDefaultTimezone(tx) : "UTC",
    now,
  });
}

export function readMediaProgress(value: unknown): StoredMediaProgress {
  const record =
    value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  const duration = record["durationSeconds"];
  const durationSeconds =
    typeof duration === "number" &&
    Number.isFinite(duration) &&
    duration > 0 &&
    duration <= LESSON_WATCH_LIMITS.maxSeconds
      ? duration
      : null;
  const rawWatched = Array.isArray(record["watched"]) ? record["watched"] : [];
  const watched = normalizeWatchedRanges(
    rawWatched.filter(
      (range): range is [number, number] =>
        Array.isArray(range) &&
        range.length === 2 &&
        typeof range[0] === "number" &&
        typeof range[1] === "number",
    ),
    durationSeconds,
  );
  const joined = record["joinedLiveAt"];
  const joinedLiveAt =
    typeof joined === "string" && !Number.isNaN(Date.parse(joined)) ? joined : null;
  return { watched, durationSeconds, joinedLiveAt };
}

/** The media progress after one save from the player. */
export function applyMediaInput(
  stored: StoredMediaProgress,
  input: {
    watched?: ReadonlyArray<readonly [number, number]> | undefined;
    mediaDurationSeconds?: number | undefined;
    joinedLive?: boolean | undefined;
  },
  rule: LessonCompletionRule,
  now: Date,
): { next: StoredMediaProgress; changed: boolean } {
  const tracksMedia = rule.kind === "watch" || (rule.kind === "live" && rule.recordingTrackable);
  let changed = false;
  let { durationSeconds, joinedLiveAt } = stored;
  let watched = stored.watched;

  if (tracksMedia && input.mediaDurationSeconds !== undefined) {
    const reported = Math.min(input.mediaDurationSeconds, LESSON_WATCH_LIMITS.maxSeconds);
    if (reported > 0 && reported !== durationSeconds) {
      durationSeconds = reported;
      changed = true;
    }
  }

  if (tracksMedia && input.watched && input.watched.length > 0) {
    watched = normalizeWatchedRanges([...stored.watched, ...input.watched], durationSeconds);
    changed = true;
  }

  // Joining counts only while the class is open or on; a join sent before
  // or after it (an old tab, a hand-made request) is ignored.
  if (
    input.joinedLive === true &&
    rule.kind === "live" &&
    (rule.phase === "open" || rule.phase === "live") &&
    !joinedLiveAt
  ) {
    joinedLiveAt = now.toISOString();
    changed = true;
  }

  return { next: { watched, durationSeconds, joinedLiveAt }, changed };
}

export type MediaCompletion = {
  /** The rule is met: complete the lesson. */
  met: boolean;
  /** "Mark complete" is refused: the rule applies and isn't met yet. */
  manualBlocked: boolean;
  watchedPct: number;
};

export function evaluateMediaCompletion(
  rule: LessonCompletionRule,
  media: StoredMediaProgress,
): MediaCompletion {
  const watchedPct = watchedPercent(media.watched, media.durationSeconds);
  if (rule.kind === "manual") return { met: false, manualBlocked: false, watchedPct };

  const watchedEnough = media.durationSeconds !== null && watchedPct >= rule.requiredPct;
  if (rule.kind === "watch") {
    return {
      met: watchedEnough,
      manualBlocked: media.durationSeconds !== null && !watchedEnough,
      watchedPct,
    };
  }

  const joinedAndOver = media.joinedLiveAt !== null && rule.phase === "ended";
  const recordingMet = rule.recordingTrackable && watchedEnough;
  const met = joinedAndOver || recordingMet;
  // Before and during the class the way to complete is joining. Afterwards a
  // learner who missed it watches the recording; with no recording to follow
  // (none yet, or a Drive or Zoom cloud link) "Mark complete" is left to them.
  const manualBlocked =
    !met && (rule.phase !== "ended" || (rule.recordingTrackable && media.durationSeconds !== null));
  return { met, manualBlocked, watchedPct };
}

export function lessonWatchRequired(rule: LessonCompletionRule): AtlasHttpError {
  const pct = rule.kind === "manual" ? 100 : rule.requiredPct;
  return new AtlasHttpError({
    code: "VALIDATION_ERROR",
    status: 409,
    message:
      rule.kind === "live"
        ? rule.phase === "ended"
          ? `Watch ${String(pct)}% of the recording to complete this lesson.`
          : "Join the class from this lesson to complete it."
        : `Watch ${String(pct)}% to complete this lesson.`,
  });
}

/** What the player shows: null when the lesson keeps "Mark complete". */
export function mediaProgressProjection(rule: LessonCompletionRule, media: StoredMediaProgress) {
  if (rule.kind === "manual") return null;
  const { watchedPct } = evaluateMediaCompletion(rule, media);
  return {
    rule: rule.kind,
    requiredPct: rule.requiredPct,
    watchedPct,
    durationSeconds: media.durationSeconds,
    watched: media.watched,
    joinedLiveAt: media.joinedLiveAt,
  };
}
