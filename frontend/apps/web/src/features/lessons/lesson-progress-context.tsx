"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { z } from "zod";
import type { lessonMediaProgressSchema } from "@atlas/contracts/lessons/lesson-schemas";
import {
  LESSON_WATCH_LIMITS,
  normalizeWatchedRanges,
  watchedPercent,
  type WatchedRange,
} from "@atlas/contracts/lessons/lesson-watch.contract";
import type { LiveClassPhase } from "@atlas/contracts/lessons/live-class.contract";
import { ClientApiError, clientApi, toast } from "../../lib/client-api";
import { captureProductEvent } from "../../observability/capture-product-event";

export type LessonMediaProgress = z.infer<typeof lessonMediaProgressSchema>;

export type LessonProgressState = {
  status: "not_started" | "in_progress" | "completed";
  progressPct: number;
  positionSeconds: number | null;
  completedAt: string | null;
  lastSeenAt: string | null;
  /** Watching or joining completes the lesson; null or absent: "Mark complete". */
  media?: LessonMediaProgress | null | undefined;
};

type AutosaveState = "idle" | "saving" | "saved" | "error";

/** What the lesson's player reports: the parts played and where it is. */
export type PlaybackTracker = {
  /** Where to start the player: the saved place, in seconds. */
  resumeFrom: number | null;
  /** The player knows the media's length (and whether it's audio). */
  ready: (durationSeconds: number, medium?: "video" | "audio") => void;
  /** Seconds start..end were played. */
  played: (start: number, end: number) => void;
  /** The playhead, for resuming later. */
  position: (seconds: number) => void;
  /** Save now (paused, ended, leaving the page). */
  flush: () => void;
};

type LessonProgressContextValue = {
  lessonId: string;
  progress: LessonProgressState;
  autosave: AutosaveState;
  markComplete: () => Promise<void>;
  updatePosition: (positionSeconds: number) => Promise<void>;
  completeBusy: boolean;
  completeError: string | null;
  /** Share played so far, including what hasn't been saved yet. */
  watchedPct: number;
  /** The media's length, from the player or an earlier visit; null until known. */
  mediaDurationSeconds: number | null;
  /** "audio" once an audio player has reported, for "Listen" instead of "Watch". */
  medium: "video" | "audio";
  playback: PlaybackTracker;
  /** The learner opened the live class's join link. */
  joinLive: () => void;
  /** The live class's phase, as the live class card shows it. */
  livePhase: LiveClassPhase | null;
  reportLivePhase: (phase: LiveClassPhase) => void;
  /** The lesson's trading drill completes it: "Mark complete" waits for a pass. */
  drillGate: boolean;
  setDrillGate: (gate: boolean) => void;
  /** Passing the drill completed the lesson on the server. */
  completedByDrill: () => void;
};

const LessonProgressContext = createContext<LessonProgressContextValue | null>(null);

/** Seconds between saves while the video plays. */
const SAVE_EVERY_MS = 15_000;

function defaultProgress(): LessonProgressState {
  return {
    status: "not_started",
    progressPct: 0,
    positionSeconds: null,
    completedAt: null,
    lastSeenAt: null,
    media: null,
  };
}

type LessonProgressProviderProps = {
  lessonId: string;
  initialProgress: LessonProgressState | null | undefined;
  children: ReactNode;
};

export function LessonProgressProvider({
  lessonId,
  initialProgress,
  children,
}: LessonProgressProviderProps) {
  const [progress, setProgress] = useState<LessonProgressState>(
    initialProgress ?? defaultProgress(),
  );
  const [autosave, setAutosave] = useState<AutosaveState>("idle");
  const [completeBusy, setCompleteBusy] = useState(false);
  const [completeError, setCompleteError] = useState<string | null>(null);
  const [livePhase, setLivePhase] = useState<LiveClassPhase | null>(null);
  const [drillGate, setDrillGate] = useState(false);

  const initialMedia = initialProgress?.media ?? null;
  const tracksMedia = initialMedia !== null;
  const [mediaDurationSeconds, setMediaDurationSeconds] = useState<number | null>(
    initialMedia?.durationSeconds ?? null,
  );
  const [watchedPct, setWatchedPct] = useState(initialMedia?.watchedPct ?? 0);
  const [medium, setMedium] = useState<"video" | "audio">("video");
  const [resumeFrom] = useState<number | null>(initialProgress?.positionSeconds ?? null);

  // Playback is kept in refs: the player reports several times a second and
  // only the rounded share needs to re-render anything.
  const statusRef = useRef(progress.status);
  const requiredRef = useRef(initialMedia?.requiredPct ?? null);
  const durationRef = useRef<number | null>(initialMedia?.durationSeconds ?? null);
  const watchedRef = useRef<WatchedRange[]>(initialMedia?.watched ?? []);
  const pendingRef = useRef<WatchedRange[]>([]);
  const positionRef = useRef<number | null>(null);
  const durationUnsavedRef = useRef(false);
  const savingRef = useRef(false);

  useEffect(() => {
    statusRef.current = progress.status;
    requiredRef.current = progress.media?.requiredPct ?? null;
  }, [progress.media?.requiredPct, progress.status]);

  const applySaved = useCallback((saved: LessonProgressState) => {
    const wasCompleted = statusRef.current === "completed";
    statusRef.current = saved.status;
    setProgress(saved);
    if (saved.media) {
      watchedRef.current = normalizeWatchedRanges(
        [...saved.media.watched, ...pendingRef.current],
        durationRef.current ?? saved.media.durationSeconds,
      );
      setWatchedPct((current) =>
        Math.max(
          saved.media?.watchedPct ?? 0,
          durationRef.current ? watchedPercent(watchedRef.current, durationRef.current) : current,
        ),
      );
    }
    if (!wasCompleted && saved.status === "completed" && saved.media) {
      toast.success("Lesson complete");
      captureProductEvent("lesson_completed", {
        routeGroup: "learner",
        source: saved.media.rule === "live" ? "live_class" : "lesson_player_watch",
        contentType: "lesson",
        outcome: "completed",
      });
    }
  }, []);

  const flushPlayback = useCallback(async () => {
    if (savingRef.current) return;
    const ranges = normalizeWatchedRanges(pendingRef.current, durationRef.current);
    if (ranges.length === 0 && !durationUnsavedRef.current) return;

    const sending = ranges.slice(0, LESSON_WATCH_LIMITS.maxRangesPerSave);
    pendingRef.current = ranges.slice(LESSON_WATCH_LIMITS.maxRangesPerSave);
    const sendingDuration = durationUnsavedRef.current;
    durationUnsavedRef.current = false;
    savingRef.current = true;
    try {
      const response = await clientApi.post<{ data: LessonProgressState }>(
        `/api/v1/lessons/${lessonId}/progress`,
        {
          watched: sending,
          ...(positionRef.current !== null
            ? { positionSeconds: Math.max(0, Math.floor(positionRef.current)) }
            : {}),
          ...(durationRef.current ? { mediaDurationSeconds: durationRef.current } : {}),
        },
        `lesson-watch-${lessonId}`,
      );
      applySaved(response.data);
      setAutosave("saved");
    } catch {
      // Kept for the next save: nothing played is lost to a dropped request.
      pendingRef.current = [...sending, ...pendingRef.current];
      if (sendingDuration) durationUnsavedRef.current = true;
      setAutosave("error");
    } finally {
      savingRef.current = false;
    }
  }, [applySaved, lessonId]);

  const playback = useMemo<PlaybackTracker>(
    () => ({
      resumeFrom,
      ready: (durationSeconds, kind = "video") => {
        if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return;
        setMedium(kind);
        const rounded = Math.round(durationSeconds * 10) / 10;
        if (durationRef.current !== null && Math.abs(durationRef.current - rounded) < 1) return;
        durationRef.current = rounded;
        durationUnsavedRef.current = true;
        setMediaDurationSeconds(rounded);
        setWatchedPct(watchedPercent(watchedRef.current, rounded));
        void flushPlayback();
      },
      played: (start, end) => {
        if (!(end > start)) return;
        pendingRef.current.push([start, end]);
        watchedRef.current = normalizeWatchedRanges(
          [...watchedRef.current, [start, end]],
          durationRef.current,
        );
        const duration = durationRef.current;
        if (!duration) return;
        const pct = watchedPercent(watchedRef.current, duration);
        setWatchedPct(pct);
        const required = requiredRef.current;
        // Reaching the share saves at once, so the tick doesn't wait for the
        // next 15-second save.
        if (required !== null && pct >= required && statusRef.current !== "completed") {
          void flushPlayback();
        }
      },
      position: (seconds) => {
        if (Number.isFinite(seconds) && seconds >= 0) positionRef.current = seconds;
      },
      flush: () => {
        void flushPlayback();
      },
    }),
    [flushPlayback, resumeFrom],
  );

  // Save what was played every 15 seconds, and when the learner leaves.
  useEffect(() => {
    if (!tracksMedia) return;
    const timer = window.setInterval(() => {
      void flushPlayback();
    }, SAVE_EVERY_MS);
    const onHide = () => {
      if (document.visibilityState === "hidden") void flushPlayback();
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onHide);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onHide);
      void flushPlayback();
    };
  }, [flushPlayback, tracksMedia]);

  const joinLive = useCallback(() => {
    if (progress.media?.rule !== "live" || progress.media.joinedLiveAt) return;
    void clientApi
      .post<{ data: LessonProgressState }>(
        `/api/v1/lessons/${lessonId}/progress`,
        { joinedLive: true },
        `lesson-live-join-${lessonId}`,
      )
      .then((response) => {
        applySaved(response.data);
      })
      .catch(() => {
        // The meeting opens either way; the next visit can't record the join,
        // so the learner keeps "Mark complete" after the class instead.
      });
  }, [applySaved, lessonId, progress.media]);

  // A learner who joined and still has the lesson open gets the tick when the
  // class ends; one who left gets it from the worker (live-class-attendance.ts).
  const endedCheckDone = useRef(false);
  useEffect(() => {
    if (
      livePhase !== "ended" ||
      endedCheckDone.current ||
      progress.status === "completed" ||
      !progress.media?.joinedLiveAt
    ) {
      return;
    }
    endedCheckDone.current = true;
    void clientApi
      .post<{ data: LessonProgressState }>(
        `/api/v1/lessons/${lessonId}/progress`,
        {},
        `lesson-live-ended-${lessonId}`,
      )
      .then((response) => {
        applySaved(response.data);
      })
      .catch(() => {
        endedCheckDone.current = false;
      });
  }, [applySaved, lessonId, livePhase, progress.media?.joinedLiveAt, progress.status]);

  const updatePosition = useCallback(
    async (positionSeconds: number) => {
      if (progress.status === "completed") return;

      const previous = progress;
      const optimistic: LessonProgressState = {
        ...progress,
        status: progress.status === "not_started" ? "in_progress" : progress.status,
        positionSeconds,
        lastSeenAt: new Date().toISOString(),
      };
      setProgress(optimistic);
      setAutosave("saving");

      try {
        const response = await clientApi.post<{ data: LessonProgressState }>(
          `/api/v1/lessons/${lessonId}/progress`,
          { positionSeconds, completed: false },
          `lesson-progress-${lessonId}`,
        );
        applySaved(response.data);
        setAutosave("saved");
      } catch {
        setProgress(previous);
        setAutosave("error");
      }
    },
    [applySaved, lessonId, progress],
  );

  const markComplete = useCallback(async () => {
    if (progress.status === "completed" || completeBusy) return;

    setCompleteBusy(true);
    setCompleteError(null);

    const optimistic: LessonProgressState = {
      ...progress,
      status: "completed",
      progressPct: 100,
      completedAt: new Date().toISOString(),
    };
    const previous = progress;
    setProgress(optimistic);
    setAutosave("saving");

    try {
      const response = await clientApi.post<{ data: LessonProgressState }>(
        `/api/v1/lessons/${lessonId}/progress`,
        { completed: true, positionSeconds: progress.positionSeconds ?? 0 },
        `lesson-complete-${lessonId}`,
      );
      statusRef.current = response.data.status;
      setProgress(response.data);
      setAutosave("saved");
      captureProductEvent("lesson_completed", {
        routeGroup: "learner",
        source: "lesson_player",
        contentType: "lesson",
        outcome: "completed",
      });
    } catch (completeError) {
      setProgress(previous);
      setCompleteError(
        completeError instanceof ClientApiError
          ? completeError.message
          : "Failed to save progress.",
      );
      setAutosave("error");
    } finally {
      setCompleteBusy(false);
    }
  }, [completeBusy, lessonId, progress]);

  const completedByDrill = useCallback(() => {
    if (statusRef.current === "completed") return;
    statusRef.current = "completed";
    setProgress((current) => ({
      ...current,
      status: "completed",
      progressPct: 100,
      completedAt: current.completedAt ?? new Date().toISOString(),
    }));
    toast.success("Lesson complete");
    captureProductEvent("lesson_completed", {
      routeGroup: "learner",
      source: "lesson_drill",
      contentType: "lesson",
      outcome: "completed",
    });
  }, []);

  const value = useMemo(
    () => ({
      lessonId,
      progress,
      autosave,
      markComplete,
      updatePosition,
      completeBusy,
      completeError,
      watchedPct,
      mediaDurationSeconds,
      medium,
      playback,
      joinLive,
      livePhase,
      reportLivePhase: setLivePhase,
      drillGate,
      setDrillGate,
      completedByDrill,
    }),
    [
      autosave,
      completeBusy,
      completeError,
      completedByDrill,
      drillGate,
      joinLive,
      lessonId,
      livePhase,
      markComplete,
      mediaDurationSeconds,
      medium,
      playback,
      progress,
      updatePosition,
      watchedPct,
    ],
  );

  return <LessonProgressContext.Provider value={value}>{children}</LessonProgressContext.Provider>;
}

export function useLessonProgress(): LessonProgressContextValue {
  const context = useContext(LessonProgressContext);
  if (!context) {
    throw new Error("useLessonProgress must be used within LessonProgressProvider");
  }
  return context;
}

/** Null outside a learner's lesson (the Studio preview): nothing is tracked there. */
export function useOptionalLessonProgress(): LessonProgressContextValue | null {
  return useContext(LessonProgressContext);
}
