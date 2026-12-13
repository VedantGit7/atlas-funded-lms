"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, LogOut } from "lucide-react";
import type { z } from "zod";
import { ClientApiError, clientApi } from "../../../lib/client-api";
import { captureProductEvent } from "../../../observability/capture-product-event";
import type {
  dueQueueResponseSchema,
  practiceEngineSchema,
  safePracticeCardSchema,
  startPracticeSessionResponseSchema,
  submitPracticeResponseResponseSchema,
  completePracticeSessionResponseSchema,
} from "@atlas/contracts/practice/practice.schemas";
import { ChoiceCard } from "./ChoiceCard";
import { MatchCard } from "./MatchCard";
import { TestTimer } from "./TestTimer";
import { PracticeHub, type RoundSize } from "./PracticeHub";
import { SwipeSessionSummaryDialog, type SessionEnd } from "./SwipeSessionSummaryDialog";
import { LearnerConfirmDialog } from "../../../components/shells/LearnerConfirmDialog";
import {
  SwipeCardPreview,
  type SwipeAction,
} from "../../item-registry/components/swipe-card-preview";

type DueQueueData = z.infer<typeof dueQueueResponseSchema>["data"];
type SafeCard = z.infer<typeof safePracticeCardSchema>;
type PracticeEngine = z.infer<typeof practiceEngineSchema>;
type StartSessionResponse = z.infer<typeof startPracticeSessionResponseSchema>;
type SubmitResponseEnvelope = z.infer<typeof submitPracticeResponseResponseSchema>;
type CompleteResponseEnvelope = z.infer<typeof completePracticeSessionResponseSchema>;
type SessionState = StartSessionResponse["data"]["session"];
type SubmitResponseData = SubmitResponseEnvelope["data"];
type CompleteSummary = CompleteResponseEnvelope["data"]["summary"];

type RoundChoice = {
  mode: "due" | "collection";
  engine: PracticeEngine;
  collectionId?: string;
};

type SwipePracticeClientProps = {
  initialDue: DueQueueData;
  /** Opened from a course page's "Practise this course". */
  course?: { id: string; title: string } | null;
};

function readStem(card: SafeCard | null): string {
  if (!card) return "";
  const stem = card.contentJson["stem"];
  return typeof stem === "string" ? stem : "Swipe card";
}

function createResponseKey(sessionId: string, itemId: string): string {
  return `practice-response-${sessionId}-${itemId}`;
}

export function SwipePracticeClient({ initialDue, course = null }: SwipePracticeClientProps) {
  const [dueData] = useState(initialDue);
  const [session, setSession] = useState<SessionState | null>(null);
  const [card, setCard] = useState<SafeCard | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [queuedNextCard, setQueuedNextCard] = useState<SafeCard | null>(null);
  const [feedback, setFeedback] = useState<SubmitResponseData["response"] | null>(null);
  /** The side the learner swiped, to say whether the statement was true or false. */
  const [lastSwipe, setLastSwipe] = useState<SwipeAction | null>(null);
  /** The answer stays on screen until the learner moves on (explanations need reading). */
  const [needsContinue, setNeedsContinue] = useState(false);
  const [starting, setStarting] = useState(false);
  /** Most cards in a round; a smaller set makes a shorter round. */
  const [roundSize, setRoundSize] = useState<RoundSize>(10);
  /** What the current round was started from, for "Play next round". */
  const [lastRound, setLastRound] = useState<RoundChoice | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [completionSummary, setCompletionSummary] = useState<CompleteSummary | null>(null);
  /** The "leave this session?" question, asked once some answers are in. */
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [ended, setEnded] = useState<SessionEnd>("finished");
  /** Right answers so far, for the results of a session left early. */
  const [correctSoFar, setCorrectSoFar] = useState(0);
  const advanceTimerRef = useRef<number | undefined>(undefined);
  const pendingRef = useRef<{ itemId: string; idempotencyKey: string } | null>(null);
  const cardStartedAtRef = useRef<number>(Date.now());
  const reducedMotion = useMemo(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    [],
  );

  const completeSession = useCallback(async (activeSession: SessionState): Promise<boolean> => {
    setCompleting(true);
    setError(null);
    try {
      const result = await clientApi.post<CompleteResponseEnvelope>(
        `/api/v1/practice-sessions/${activeSession.id}/complete`,
        {},
        `practice-complete-${activeSession.id}`,
      );
      setCompletionSummary(result.data.summary);
      setEnded("finished");
      captureProductEvent("swipe_session_completed", {
        routeGroup: "learner",
        source: "practice",
        outcome: "completed",
      });
      setSummaryOpen(true);
      setSession({
        ...activeSession,
        status: "completed",
        answeredCount: result.data.summary.answeredCount,
      });
      setCard(null);
      return true;
    } catch (err) {
      setError(err instanceof ClientApiError ? err.message : "Unable to complete session.");
      return false;
    } finally {
      setCompleting(false);
    }
  }, []);

  /** Back to the decks; the answers given so far are already saved. */
  const backToPractice = useCallback(() => {
    window.clearTimeout(advanceTimerRef.current);
    setLeaveOpen(false);
    setSummaryOpen(false);
    setSession(null);
    setCard(null);
    setFeedback(null);
    setQueuedNextCard(null);
    setRevealed(false);
    setLastSwipe(null);
    setNeedsContinue(false);
    setError(null);
  }, []);

  const advanceToNextCard = useCallback(
    async (activeSession: SessionState, next: SafeCard | null) => {
      setFeedback(null);
      setRevealed(false);
      setLastSwipe(null);
      setNeedsContinue(false);
      if (next) {
        setCard(next);
        setQueuedNextCard(null);
        return;
      }

      if (activeSession.answeredCount >= activeSession.totalItems) {
        await completeSession(activeSession);
        return;
      }

      setCard(null);
    },
    [completeSession],
  );

  const submitResponse = useCallback(
    async (
      payload:
        | { action: "known" | "unknown" }
        | { pairs: Record<string, string> }
        | { selectedOptionId: string },
    ) => {
      if (!session || !card || submitting || completing || feedback || leaveOpen) return;

      const idempotencyKey =
        pendingRef.current?.itemId === card.itemId
          ? pendingRef.current.idempotencyKey
          : createResponseKey(session.id, card.itemId);

      pendingRef.current = { itemId: card.itemId, idempotencyKey };

      setSubmitting(true);
      setError(null);

      const latencyMs = Math.max(0, Date.now() - cardStartedAtRef.current);

      try {
        const result = await clientApi.postWithKey<SubmitResponseEnvelope>(
          `/api/v1/practice-sessions/${session.id}/responses`,
          { itemId: card.itemId, ...payload, latencyMs },
          idempotencyKey,
        );

        pendingRef.current = null;
        const nextSession = {
          ...session,
          answeredCount: result.data.progress.answeredCount,
        };

        setSession(nextSession);
        setQueuedNextCard(result.data.nextCard);

        // Timed tests reveal nothing per answer; move on immediately.
        if (nextSession.engine === "test") {
          await advanceToNextCard(nextSession, result.data.nextCard);
          return;
        }

        setFeedback(result.data.response);
        if (result.data.response.isCorrect) setCorrectSoFar((count) => count + 1);

        if (
          !result.data.nextCard &&
          result.data.progress.answeredCount >= result.data.progress.totalItems
        ) {
          await completeSession(nextSession);
          return;
        }

        // A swipe card moves on by itself only when the learner was right and
        // there is nothing to read; otherwise they read the answer and go on.
        const isSwipeCard = card.rendererKey === "swipe";
        const quickMove =
          !reducedMotion &&
          (!isSwipeCard ||
            (result.data.response.isCorrect === true && !result.data.response.explanation));
        if (!quickMove) {
          setNeedsContinue(true);
          return;
        }

        advanceTimerRef.current = window.setTimeout(
          () => {
            void advanceToNextCard(nextSession, result.data.nextCard);
          },
          isSwipeCard ? 1100 : 900,
        );
      } catch (err) {
        setError(err instanceof ClientApiError ? err.message : "Unable to submit response.");
      } finally {
        setSubmitting(false);
      }
    },
    [
      advanceToNextCard,
      card,
      completeSession,
      completing,
      feedback,
      leaveOpen,
      reducedMotion,
      session,
      submitting,
    ],
  );

  useEffect(() => {
    cardStartedAtRef.current = Date.now();
  }, [card?.itemId]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (!session || submitting || completing || leaveOpen) return;
      if (feedback) {
        if (needsContinue && (event.key === "Enter" || event.key === "ArrowRight")) {
          event.preventDefault();
          void advanceToNextCard(session, queuedNextCard);
        }
        return;
      }
      // Swipe cards take ← and → themselves, so the card flies off first.
      if (card?.rendererKey === "swipe") return;
      // Graded cards submit from their own control, not the keyboard.
      if (card?.rendererKey === "matching" || card?.rendererKey === "choice") return;
      // Flashcards must be revealed before they can be self-rated.
      if (card?.rendererKey === "flashcard" && !revealed) return;
      if (event.key === "ArrowRight" || event.key.toLowerCase() === "k") {
        event.preventDefault();
        void submitResponse({ action: "known" });
      }
      if (event.key === "ArrowLeft" || event.key.toLowerCase() === "u") {
        event.preventDefault();
        void submitResponse({ action: "unknown" });
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [
    advanceToNextCard,
    card,
    completing,
    feedback,
    needsContinue,
    queuedNextCard,
    revealed,
    session,
    submitResponse,
    submitting,
  ]);

  async function startSession(args: RoundChoice) {
    setStarting(true);
    setError(null);
    try {
      const result = await clientApi.post<StartSessionResponse>(
        "/api/v1/practice-sessions",
        {
          mode: args.mode,
          engine: args.engine,
          ...(args.collectionId ? { collectionId: args.collectionId } : {}),
          maxItems: roundSize,
        },
        args.mode === "due"
          ? `practice-start-due-${args.engine}`
          : `practice-start-deck-${args.engine}-${args.collectionId ?? "deck"}`,
      );
      setSession(result.data.session);
      setCard(result.data.card);
      setLastRound(args);
      setCorrectSoFar(0);
      setCompletionSummary(null);
      setEnded("finished");
      setSummaryOpen(false);
      setRevealed(false);
      setFeedback(null);
      setLastSwipe(null);
      setNeedsContinue(false);
      setQueuedNextCard(null);
    } catch (err) {
      setError(err instanceof ClientApiError ? err.message : "Unable to start practice session.");
    } finally {
      setStarting(false);
    }
  }

  if (!session) {
    return (
      <div className="space-y-4">
        <PracticeHub
          due={dueData}
          course={course}
          starting={starting}
          roundSize={roundSize}
          onRoundSizeChange={setRoundSize}
          onStartDue={(engine) => {
            void startSession({ mode: "due", engine });
          }}
          onStartDeck={(collectionId, engine) => {
            void startSession({ mode: "collection", engine, collectionId });
          }}
        />
        {error ? (
          <p className="mx-auto max-w-5xl text-sm text-[var(--destructive)]" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    );
  }

  const isFlashcard = card?.rendererKey === "flashcard";
  const isSwipeCard = card?.rendererKey === "swipe";

  const activeSession = session;
  const allAnswered = activeSession.answeredCount >= activeSession.totalItems;

  // The server only completes a session once every card is answered (completing
  // it awards XP), so one that stops early shows its own results instead.
  const endWithoutFinishing = (reason: "left" | "timeup") => {
    window.clearTimeout(advanceTimerRef.current);
    setLeaveOpen(false);
    setCard(null);
    setFeedback(null);
    setEnded(reason);
    setSummaryOpen(true);
  };

  const handleExpire = () => {
    if (activeSession.status === "completed" || completing || summaryOpen) return;
    endWithoutFinishing("timeup");
  };

  const requestLeave = () => {
    if (activeSession.answeredCount === 0 || activeSession.status === "completed") {
      backToPractice();
      return;
    }
    // Every card is answered but finishing failed (offline, say): try once
    // more, and leave either way.
    if (allAnswered) {
      void completeSession(activeSession).then((finished) => {
        if (!finished) backToPractice();
      });
      return;
    }
    setLeaveOpen(true);
  };

  return (
    <section className="mx-auto max-w-2xl space-y-6" aria-live="polite">
      <div className="flex items-center justify-between gap-3 text-sm">
        <span className="flex items-center gap-3">
          <button
            type="button"
            onClick={requestLeave}
            disabled={completing || submitting}
            data-testid="practice-exit"
            className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-sm font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 disabled:opacity-50"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Exit
          </button>
          <span className="font-semibold text-foreground" data-testid="swipe-progress">
            Progress: {session.answeredCount} / {session.totalItems}
          </span>
        </span>
        <span className="flex items-center gap-3 text-muted-foreground">
          {session.expiresAt && !allAnswered ? (
            <TestTimer expiresAt={session.expiresAt} onExpire={handleExpire} />
          ) : null}
          {session.mode === "due" ? "Due queue session" : "Deck session"}
        </span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
        <div
          className="h-full rounded-full bg-primary transition-[width] duration-500"
          style={{
            width: `${String(session.totalItems > 0 ? Math.round((session.answeredCount / session.totalItems) * 100) : 0)}%`,
          }}
        />
      </div>

      {isSwipeCard ? (
        feedback ? (
          <SwipeAnswer
            stem={readStem(card)}
            swiped={lastSwipe}
            isCorrect={feedback.isCorrect}
            explanation={feedback.explanation ?? null}
            showNext={needsContinue}
            onNext={() => {
              void advanceToNextCard(session, queuedNextCard);
            }}
          />
        ) : submitting ? (
          <div
            className="mx-auto flex h-[340px] max-w-[360px] items-center justify-center rounded-[24px] border border-dashed border-border text-sm text-muted-foreground sm:h-[360px]"
            role="status"
          >
            Checking your answer…
          </div>
        ) : (
          <SwipeCardPreview
            key={card.itemId}
            stem={readStem(card)}
            tone="learner"
            keyboard
            disabled={completing || leaveOpen}
            onSwipe={(action) => {
              setLastSwipe(action);
              void submitResponse({ action });
            }}
          />
        )
      ) : (
        <>
          <div
            className={`flex min-h-[220px] flex-col items-center justify-center gap-4 rounded-2xl border border-border bg-card p-8 text-center shadow-sm ${reducedMotion ? "" : "transition-transform duration-300"}`}
            data-testid="swipe-card"
          >
            <p className="text-xl font-semibold text-foreground">{readStem(card)}</p>
            {isFlashcard && revealed ? (
              <div className="w-full border-t border-border pt-4" data-testid="flashcard-back">
                <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                  Answer
                </p>
                <p className="mt-1 text-base leading-relaxed text-foreground/90">
                  {card.explanation ?? "No explanation was added for this card."}
                </p>
              </div>
            ) : null}
          </div>

          {!feedback && card && card.rendererKey === "choice" ? (
            <ChoiceCard
              options={card.options}
              disabled={submitting || completing}
              onSubmit={(selectedOptionId) => {
                void submitResponse({ selectedOptionId });
              }}
            />
          ) : !feedback && card && card.itemTypeKey === "matching" ? (
            <MatchCard
              leftItems={card.leftItems}
              rightItems={card.rightItems}
              disabled={submitting || completing}
              onSubmit={(pairs) => {
                void submitResponse({ pairs });
              }}
            />
          ) : isFlashcard && !revealed && !feedback ? (
            <div className="flex justify-center">
              <button
                type="button"
                className="inline-flex min-w-[180px] items-center justify-center rounded-xl bg-primary px-6 py-3 text-sm font-bold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-60 motion-safe:active:scale-95"
                disabled={!card}
                data-testid="flashcard-reveal-button"
                onClick={() => {
                  setRevealed(true);
                }}
              >
                Show answer
              </button>
            </div>
          ) : feedback ? (
            <div
              className="rounded-2xl border border-border bg-muted p-4 text-center"
              role="status"
              data-testid="swipe-feedback"
            >
              <p className="font-bold text-foreground">{feedback.feedbackLabel}</p>
              {feedback.explanation ? (
                <p
                  className="mx-auto mt-1 max-w-prose text-sm leading-relaxed text-foreground/90"
                  data-testid="feedback-explanation"
                >
                  {feedback.explanation}
                </p>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Server-confirmed result for this card.
                </p>
              )}
              {needsContinue ? (
                <button
                  type="button"
                  className="mt-3 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90"
                  onClick={() => {
                    void advanceToNextCard(session, queuedNextCard);
                  }}
                >
                  Continue
                </button>
              ) : null}
            </div>
          ) : (
            <div className="flex justify-center gap-4">
              <button
                type="button"
                className="inline-flex min-w-[140px] items-center justify-center gap-2 rounded-xl border border-border bg-card px-6 py-3 text-sm font-bold text-foreground transition-all hover:border-[var(--destructive)] hover:text-[var(--destructive)] disabled:opacity-60 motion-safe:active:scale-95"
                disabled={submitting || completing || !card}
                data-testid="swipe-unknown-button"
                onClick={() => {
                  void submitResponse({ action: "unknown" });
                }}
              >
                Still learning
              </button>
              <button
                type="button"
                className="inline-flex min-w-[140px] items-center justify-center gap-2 rounded-xl bg-primary px-6 py-3 text-sm font-bold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-60 motion-safe:active:scale-95"
                disabled={submitting || completing || !card}
                data-testid="swipe-known-button"
                onClick={() => {
                  void submitResponse({ action: "known" });
                }}
              >
                Got it
              </button>
            </div>
          )}
        </>
      )}

      {error ? (
        <p className="text-sm text-[var(--destructive)]" role="alert">
          {error}
        </p>
      ) : null}

      <SwipeSessionSummaryDialog
        open={summaryOpen}
        ended={ended}
        summary={
          ended === "finished" && completionSummary
            ? completionSummary
            : {
                totalItems: session.totalItems,
                answeredCount: session.answeredCount,
                // A test keeps its answers to itself until it is finished.
                correctCount: session.engine === "test" ? null : correctSoFar,
              }
        }
        onClose={backToPractice}
        starting={starting}
        error={error}
        // A round shorter than asked for used every card there is.
        nextRoundLabel={session.totalItems < roundSize ? "Play again" : "Play next round"}
        onNextRound={
          lastRound && ended !== "left"
            ? () => {
                void startSession(lastRound);
              }
            : null
        }
      />

      <LearnerConfirmDialog
        open={leaveOpen}
        title={session.engine === "test" ? "Leave this test?" : "Leave this session?"}
        description={
          session.engine === "test"
            ? "A test is only scored when every question is answered. If you leave now, you'll need to start a new one to get a score."
            : `${session.answeredCount === 1 ? "Your answer is" : `Your ${String(session.answeredCount)} answers are`} saved. You'll see how you did, then go back to Practice.`
        }
        confirmLabel={session.engine === "test" ? "Leave test" : "Leave session"}
        cancelLabel="Keep practising"
        icon={LogOut}
        onConfirm={() => {
          endWithoutFinishing("left");
        }}
        onCancel={() => {
          setLeaveOpen(false);
        }}
      />
    </section>
  );
}

/** What the learner sees after swiping: right or wrong, the truth, and why. */
function SwipeAnswer({
  stem,
  swiped,
  isCorrect,
  explanation,
  showNext,
  onNext,
}: {
  stem: string;
  swiped: SwipeAction | null;
  isCorrect: boolean | null;
  explanation: string | null;
  showNext: boolean;
  onNext: () => void;
}) {
  const nextRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (showNext) nextRef.current?.focus();
  }, [showNext]);

  // The server says whether the swipe was right; the side swiped tells us which
  // answer that was.
  const statementTrue =
    swiped === null || isCorrect === null ? null : (swiped === "known") === isCorrect;
  const tone = isCorrect ? "var(--success)" : "var(--destructive)";

  return (
    <div
      className="mx-auto flex min-h-[340px] max-w-[360px] flex-col rounded-[24px] border-2 bg-card p-6 shadow-sm motion-safe:animate-[swipe-card-enter_0.4s_cubic-bezier(0.16,1,0.3,1)] sm:min-h-[360px]"
      style={{ borderColor: `color-mix(in srgb, ${tone} 55%, var(--border))` }}
      role="status"
      data-testid="swipe-feedback"
    >
      <p className="text-2xl font-black tracking-tight" style={{ color: tone }}>
        {isCorrect ? "Correct" : "Not quite"}
      </p>
      {statementTrue !== null ? (
        <p className="mt-1 text-sm font-semibold text-foreground">
          This statement is {statementTrue ? "true" : "false"}.
        </p>
      ) : null}

      <p className="mt-5 text-lg font-semibold leading-snug text-foreground/80">{stem}</p>

      {explanation ? (
        <p
          className="mt-4 border-t border-border pt-4 text-sm leading-relaxed text-foreground/90"
          data-testid="feedback-explanation"
        >
          {explanation}
        </p>
      ) : null}

      <div className="mt-auto pt-6">
        {showNext ? (
          <button
            ref={nextRef}
            type="button"
            className="w-full rounded-xl bg-primary px-6 py-3 text-sm font-bold text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            data-testid="swipe-next-button"
            onClick={onNext}
          >
            Next card
          </button>
        ) : (
          <p className="text-center text-xs text-muted-foreground">Next card coming up…</p>
        )}
      </div>
    </div>
  );
}
