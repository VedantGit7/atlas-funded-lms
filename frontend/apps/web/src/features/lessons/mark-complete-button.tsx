"use client";

import type { ReactNode } from "react";
import { Check, CircleCheck, PlayCircle, Video } from "lucide-react";
import { useLessonProgress } from "./lesson-progress-context";

type MarkCompleteButtonProps = {
  compact?: boolean;
  /**
   * A quiz lesson is completed by passing its quiz, and an assignment lesson
   * once the work is marked, so there is no button (QA review 1 C6: "Mark
   * complete" let learners skip the quiz; S1.12).
   */
  completedBy?: "quiz" | "assignment" | null;
};

/**
 * How much has been watched, with a notch where the lesson completes. A
 * video, audio or recording lesson completes by itself there (owner, 9 Dec
 * 2026), so this takes the place of "Mark complete".
 */
function WatchMeter({
  label,
  watchedPct,
  requiredPct,
  compact,
  verb = "watched",
}: {
  label: string;
  watchedPct: number;
  requiredPct: number;
  compact: boolean;
  verb?: "watched" | "listened to";
}) {
  const shown = Math.min(100, Math.max(0, watchedPct));
  return (
    <div className={compact ? "w-full space-y-1.5" : "w-full max-w-sm space-y-2"}>
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <p className="inline-flex items-center gap-1.5 font-medium text-foreground">
          <PlayCircle className="h-4 w-4 text-primary" aria-hidden="true" />
          {label}
        </p>
        <p className="shrink-0 tabular-nums text-muted-foreground">
          {shown}% {verb}
        </p>
      </div>
      <div
        role="progressbar"
        aria-label={verb === "watched" ? "Watched" : "Listened to"}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={shown}
        aria-valuetext={`${String(shown)}% ${verb}, ${String(requiredPct)}% completes the lesson`}
        className="relative h-2 w-full overflow-hidden rounded-full bg-muted"
      >
        <div
          className="h-full rounded-full bg-primary transition-[width] duration-500 ease-out motion-reduce:transition-none"
          style={{ width: `${String(shown)}%` }}
        />
        {requiredPct < 100 ? (
          <span
            aria-hidden="true"
            className="absolute inset-y-0 w-0.5 bg-foreground/40"
            style={{ left: `${String(requiredPct)}%` }}
          />
        ) : null}
      </div>
    </div>
  );
}

function Hint({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <p className="inline-flex items-start gap-2 text-sm text-muted-foreground">
      <span className="mt-0.5 shrink-0 text-primary" aria-hidden="true">
        {icon}
      </span>
      <span>{children}</span>
    </p>
  );
}

export function MarkCompleteButton({
  compact = false,
  completedBy = null,
}: MarkCompleteButtonProps) {
  const {
    progress,
    markComplete,
    completeBusy,
    completeError,
    watchedPct,
    mediaDurationSeconds,
    medium,
    livePhase,
    drillGate,
  } = useLessonProgress();

  if (progress.status === "completed") {
    return (
      <p
        role="status"
        className="inline-flex items-center gap-2 text-sm font-medium text-success-text"
      >
        <CircleCheck className="h-4 w-4 text-success" aria-hidden="true" />
        Lesson completed
      </p>
    );
  }

  if (completedBy) {
    return (
      <p className="text-sm text-muted-foreground">
        {completedBy === "assignment"
          ? "This lesson completes once your work is handed in and marked."
          : "Pass the quiz to complete this lesson."}
      </p>
    );
  }

  if (drillGate) {
    return <p className="text-sm text-muted-foreground">Pass the drill to complete this lesson.</p>;
  }

  const media = progress.media ?? null;
  // Until the player has said how long the video is, the share can't be
  // counted: a video that won't load keeps "Mark complete".
  const tracking = media !== null && mediaDurationSeconds !== null;

  if (media?.rule === "watch" && tracking) {
    return (
      <WatchMeter
        label={
          medium === "audio"
            ? `Listen to ${String(media.requiredPct)}% to complete`
            : `Watch ${String(media.requiredPct)}% to complete`
        }
        watchedPct={watchedPct}
        requiredPct={media.requiredPct}
        compact={compact}
        verb={medium === "audio" ? "listened to" : "watched"}
      />
    );
  }

  // The class card reports its phase once the page runs in the browser.
  if (media?.rule === "live" && livePhase !== "ended") {
    return (
      <Hint icon={<Video className="h-4 w-4" />}>
        {media.joinedLiveAt
          ? "You joined this class. The lesson completes when it ends."
          : "Join the class from this page to complete this lesson."}
      </Hint>
    );
  }

  if (media?.rule === "live" && livePhase === "ended") {
    if (media.joinedLiveAt) {
      return (
        <Hint icon={<Video className="h-4 w-4" />}>
          You attended this class. Marking it complete…
        </Hint>
      );
    }
    if (tracking) {
      return (
        <WatchMeter
          label={`Watch ${String(media.requiredPct)}% of the recording to complete`}
          watchedPct={watchedPct}
          requiredPct={media.requiredPct}
          compact={compact}
        />
      );
    }
  }

  return (
    <div className={compact ? "space-y-1" : "space-y-2"}>
      <button
        type="button"
        className={[
          "inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 disabled:opacity-60",
          compact ? "w-full" : "",
        ].join(" ")}
        disabled={completeBusy}
        onClick={() => void markComplete()}
      >
        <Check className="h-4 w-4" aria-hidden="true" />
        {completeBusy ? "Saving…" : "Mark complete"}
      </button>
      {completeError ? (
        <p role="alert" className="text-sm text-[var(--destructive)]">
          {completeError}
        </p>
      ) : null}
    </div>
  );
}
