"use client";

type SessionSummary = {
  totalItems: number;
  answeredCount: number;
  /** Null when the score isn't known: a test that was left or ran out of time. */
  correctCount: number | null;
};

export type SessionEnd = "finished" | "left" | "timeup";

const END_TEXT: Record<SessionEnd, { title: string; body: string }> = {
  finished: {
    title: "Session complete",
    body: "Practice recorded. Your responses were saved.",
  },
  left: {
    title: "Session ended early",
    body: "Your answers were saved. Finish every card next time to complete the session.",
  },
  timeup: {
    title: "Time's up",
    body: "Your answers were saved, but a test is only scored when every question is answered in time.",
  },
};

type SwipeSessionSummaryDialogProps = {
  open: boolean;
  ended?: SessionEnd;
  summary: SessionSummary;
  onClose: () => void;
  /** Starts another round of the same game; null when the learner chose to leave. */
  onNextRound?: (() => void) | null;
  nextRoundLabel?: string;
  starting?: boolean;
  error?: string | null;
};

const buttonClass =
  "w-full rounded-lg px-4 py-2.5 font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 disabled:opacity-60";
const primaryClass = `${buttonClass} bg-primary text-primary-foreground hover:opacity-90`;
const secondaryClass = `${buttonClass} border border-border text-foreground hover:bg-muted`;

export function SwipeSessionSummaryDialog({
  open,
  ended = "finished",
  summary,
  onClose,
  onNextRound = null,
  nextRoundLabel = "Play next round",
  starting = false,
  error = null,
}: SwipeSessionSummaryDialogProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="swipe-summary-title"
    >
      <div className="w-full max-w-md rounded bg-card p-6 shadow-lg">
        <h2 id="swipe-summary-title" className="text-xl font-semibold">
          {END_TEXT[ended].title}
        </h2>
        <p className="mt-2 text-sm text-muted-foreground">{END_TEXT[ended].body}</p>

        <dl className="mt-4 space-y-2 text-sm">
          <div className="flex justify-between">
            <dt>Cards answered</dt>
            <dd>{summary.answeredCount}</dd>
          </div>
          {summary.correctCount === null ? null : (
            <div className="flex justify-between">
              <dt>Correct</dt>
              <dd>{summary.correctCount}</dd>
            </div>
          )}
          <div className="flex justify-between">
            <dt>Total cards</dt>
            <dd>{summary.totalItems}</dd>
          </div>
        </dl>

        {error ? (
          <p className="mt-4 text-sm text-[var(--destructive)]" role="alert">
            {error}
          </p>
        ) : null}

        <div className="mt-6 flex flex-col gap-2">
          {onNextRound ? (
            <button
              type="button"
              className={primaryClass}
              disabled={starting}
              data-testid="practice-next-round"
              onClick={onNextRound}
            >
              {starting ? "Starting…" : nextRoundLabel}
            </button>
          ) : null}
          <button
            type="button"
            className={onNextRound ? secondaryClass : primaryClass}
            disabled={starting}
            onClick={onClose}
          >
            {onNextRound ? "Back to Practice" : "Done"}
          </button>
        </div>
      </div>
    </div>
  );
}
