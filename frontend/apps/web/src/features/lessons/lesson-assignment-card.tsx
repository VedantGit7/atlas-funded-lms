"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { CalendarClock, CheckCircle2, ClipboardList, Hourglass } from "lucide-react";
import type { z } from "zod";
import type { lessonQuizSummarySchema } from "@atlas/contracts/lessons/lesson-schemas";
import { useStartAttempt } from "../assessments/lib/use-start-attempt";

type SubmissionSummary = z.infer<typeof lessonQuizSummarySchema>;

const cardClassName = "space-y-4 rounded-xl border border-border bg-card p-5";
const primaryActionClassName =
  "inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60";

/**
 * The time now, once the page runs in the browser (null on the server): the
 * due date is shown in the learner's own time zone, which the server can't know.
 */
function useNow(): number | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
  }, []);
  return now;
}

function formatDue(dueAt: string): string {
  return new Intl.DateTimeFormat(undefined, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(dueAt));
}

/** A mark out of the assignment's marks, from the percentage the attempt keeps. */
function formatMark(scorePercent: number, maxMarks: number | null): string {
  if (maxMarks == null || maxMarks <= 0) return `${String(Math.round(scorePercent * 10) / 10)}%`;
  const marks = Math.round((scorePercent / 100) * maxMarks * 10) / 10;
  return `${String(marks)} / ${String(maxMarks)}`;
}

type Stage = "unavailable" | "not_started" | "in_progress" | "waiting" | "marked";

function stageOf(summary: SubmissionSummary | null): Stage {
  if (!summary?.available) return "unavailable";
  if (summary.inProgressAttemptId) return "in_progress";
  const last = summary.lastAttempt;
  if (last?.status === "GRADED") return "marked";
  if (last) return "waiting";
  return "not_started";
}

/**
 * An assignment inside a lesson (QA S1.12, review 1 C25, review 2 H16): the
 * due date, the marks, where the learner's work stands (not handed in,
 * waiting to be marked, marked) and the button to hand it in or see the mark
 * and feedback. The lesson completes once the work is marked. The
 * instructions sit below, as the lesson's text.
 */
export function LessonAssignmentCard({
  assessmentId,
  summary,
  dueAt,
  maxMarks,
  preview = false,
}: {
  assessmentId: string;
  summary: SubmissionSummary | null;
  dueAt: string | null;
  maxMarks: number | null;
  preview?: boolean;
}) {
  const now = useNow();
  const attempt = useStartAttempt({
    assessmentId,
    proctoringLevel: summary?.proctoringLevel ?? 0,
  });
  const stage = stageOf(summary);
  const handedIn = stage === "waiting" || stage === "marked";
  const pastDue = dueAt != null && now != null && !handedIn && new Date(dueAt).getTime() < now;
  const last = summary?.lastAttempt ?? null;
  const resultHref = last ? `/attempts/${encodeURIComponent(last.id)}/result` : null;

  let status: ReactNode;
  let action: ReactNode = null;

  if (preview) {
    status = (
      <p className="text-sm text-muted-foreground">Learners hand in their work from here.</p>
    );
    action = (
      <button type="button" disabled className={primaryActionClassName}>
        Start assignment
      </button>
    );
  } else if (stage === "unavailable") {
    status = (
      <p className="text-sm text-muted-foreground">
        This assignment isn&apos;t open for hand-in yet.
      </p>
    );
  } else if (stage === "in_progress" && summary?.inProgressAttemptId) {
    status = (
      <p className="text-sm text-muted-foreground">
        You&apos;ve started but not handed in yet. Your work so far is saved.
      </p>
    );
    action = (
      <Link
        href={`/attempts/${encodeURIComponent(summary.inProgressAttemptId)}`}
        className={primaryActionClassName}
      >
        Continue and hand in
      </Link>
    );
  } else if (stage === "waiting") {
    status = (
      <p className="flex items-start gap-2 text-sm text-foreground">
        <Hourglass className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        Handed in. Your instructor will mark it, and you&apos;ll get a notice when they do.
      </p>
    );
  } else if (stage === "marked") {
    status = (
      <p className="flex items-start gap-2 text-sm text-foreground">
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />
        <span>
          Marked
          {last?.scorePercent != null ? (
            <>
              : <span className="font-semibold">{formatMark(last.scorePercent, maxMarks)}</span>
            </>
          ) : null}
          .
        </span>
      </p>
    );
    action = resultHref ? (
      <Link href={resultHref} className={primaryActionClassName}>
        See your mark and feedback
      </Link>
    ) : null;
  } else {
    status = (
      <p className="text-sm text-muted-foreground">
        Read the instructions below, then hand in your work. You hand in once, so check it before
        you submit.
      </p>
    );
    action = (
      <button
        type="button"
        onClick={attempt.start}
        disabled={attempt.starting}
        className={primaryActionClassName}
      >
        {attempt.starting ? "Starting…" : "Start assignment"}
      </button>
    );
  }

  return (
    <section className={cardClassName} aria-label="Assignment">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-2">
          <ClipboardList className="h-5 w-5 text-primary" aria-hidden="true" />
          <h2 className="text-base font-semibold text-foreground">Assignment</h2>
        </div>
        {pastDue ? (
          <p className="rounded-full bg-warning/15 px-3 py-1 text-xs font-semibold text-warning-text">
            Past due
          </p>
        ) : null}
      </div>

      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="rounded-lg bg-muted px-3 py-2">
          <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
            Due
          </dt>
          <dd className="text-sm font-semibold text-foreground">
            {dueAt ? (now != null ? formatDue(dueAt) : "…") : "No due date"}
          </dd>
        </div>
        <div className="rounded-lg bg-muted px-3 py-2">
          <dt className="text-xs text-muted-foreground">Marks</dt>
          <dd className="text-sm font-semibold text-foreground">
            {maxMarks != null ? `Out of ${String(maxMarks)}` : "Set by your instructor"}
          </dd>
        </div>
      </dl>

      {status}
      {pastDue && stage !== "unavailable" ? (
        <p className="text-sm text-warning-text">
          The due date has passed. You can still hand in; your instructor sees when you did.
        </p>
      ) : null}
      {action}
      {attempt.error ? (
        <p role="alert" className="text-sm text-destructive-text">
          {attempt.error}
        </p>
      ) : null}
    </section>
  );
}
