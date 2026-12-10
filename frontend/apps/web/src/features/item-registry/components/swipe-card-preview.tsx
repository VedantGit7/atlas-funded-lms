"use client";

import type { CSSProperties } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Check, X } from "lucide-react";

/**
 * A swipe card is a statement the learner judges: swipe right (or press →)
 * for true, left (or ←) for false. The answer key stores the correct side;
 * "known" is right and "unknown" is left on the wire.
 */
const SWIPE_THRESHOLD_PX = 96;
/** A quick flick decides even before the card crosses the threshold. */
const FLICK_VELOCITY_PX_PER_MS = 0.55;
const FLICK_MIN_DISTANCE_PX = 36;
const MAX_ROTATION_DEG = 16;
const FLY_OFF_MS = 380;
const SPRING_EASING = "cubic-bezier(0.34, 1.56, 0.64, 1)";
const EXIT_EASING = "cubic-bezier(0.4, 0, 0.2, 1)";

export type SwipeAction = "known" | "unknown";

type SwipeTone = "admin" | "learner";

type SwipeCardPreviewProps = {
  stem: string;
  disabled?: boolean;
  resetToken?: number;
  onSwipe: (action: SwipeAction) => void;
  /** Which screen's colours to use: the admin/quiz theme or the learner app's. */
  tone?: SwipeTone;
  /** Let ← and → swipe the card too (one card on screen at a time). */
  keyboard?: boolean;
};

type ExitSide = "left" | "right" | null;

/** The card reads its colours from these, so it fits either theme. */
const TONE_VARS: Record<SwipeTone, CSSProperties> = {
  admin: {
    "--swipe-surface": "var(--admin-surface)",
    "--swipe-surface-low": "var(--admin-surface-low)",
    "--swipe-surface-high": "var(--admin-surface-high)",
    "--swipe-border": "var(--admin-border)",
    "--swipe-outline": "var(--admin-outline)",
    "--swipe-text": "var(--admin-on-surface)",
    "--swipe-muted": "var(--admin-on-surface-variant)",
    "--swipe-accent": "var(--admin-primary)",
    "--swipe-true": "var(--admin-success)",
    "--swipe-false": "var(--admin-danger)",
  } as CSSProperties,
  learner: {
    "--swipe-surface": "var(--card)",
    "--swipe-surface-low": "var(--background)",
    "--swipe-surface-high": "var(--muted)",
    "--swipe-border": "var(--border)",
    "--swipe-outline": "var(--border)",
    "--swipe-text": "var(--foreground)",
    "--swipe-muted": "var(--muted-foreground)",
    "--swipe-accent": "var(--primary)",
    "--swipe-true": "var(--success)",
    "--swipe-false": "var(--destructive)",
  } as CSSProperties,
};

function usePrefersReducedMotion() {
  const [reduce, setReduce] = useState(false);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => {
      setReduce(media.matches);
    };
    sync();
    media.addEventListener("change", sync);
    return () => {
      media.removeEventListener("change", sync);
    };
  }, []);

  return reduce;
}

function StackCard({ depth, isPromoting }: { depth: 1 | 2; isPromoting: boolean }) {
  const scale = depth === 2 ? 0.88 : 0.94;
  const offsetY = depth === 2 ? 18 : 10;
  const opacity = depth === 2 ? 0.45 : 0.7;

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute inset-x-0 top-0 h-full rounded-[24px] border border-[color-mix(in_srgb,var(--swipe-text)_16%,var(--swipe-border))] bg-[color-mix(in_srgb,var(--swipe-surface)_88%,var(--swipe-text)_12%)] shadow-[0_8px_24px_color-mix(in_srgb,var(--swipe-text)_8%,transparent)] motion-safe:transition-[transform,opacity] motion-safe:duration-300 ${
        isPromoting ? "motion-safe:scale-[0.97] motion-safe:opacity-80" : ""
      }`}
      style={{
        transform: `scale(${String(scale)}) translateY(${String(offsetY)}px)`,
        opacity,
        zIndex: depth,
      }}
    >
      <div className="absolute inset-x-6 top-8 h-2.5 rounded-full bg-[var(--swipe-border)]" />
      <div className="absolute inset-x-6 top-14 h-2 rounded-full bg-[var(--swipe-border)] opacity-70" />
      <div className="absolute inset-x-6 top-[4.5rem] h-2 rounded-full bg-[var(--swipe-border)] opacity-50" />
    </div>
  );
}

function buzz() {
  // A short tap on phones that support it; silently nothing elsewhere.
  if (typeof navigator !== "undefined" && "vibrate" in navigator) {
    try {
      navigator.vibrate(12);
    } catch {
      /* some browsers throw when vibration is blocked */
    }
  }
}

export function SwipeCardPreview({
  stem,
  disabled = false,
  resetToken = 0,
  onSwipe,
  tone = "admin",
  keyboard = false,
}: SwipeCardPreviewProps) {
  const reduceMotion = usePrefersReducedMotion();
  const [offsetX, setOffsetX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [exitSide, setExitSide] = useState<ExitSide>(null);
  const [isSnapping, setIsSnapping] = useState(false);
  const [stackPromote, setStackPromote] = useState(false);
  const [actionPulse, setActionPulse] = useState<SwipeAction | null>(null);
  const [readyForIdle, setReadyForIdle] = useState(false);

  const startXRef = useRef(0);
  const lastMoveRef = useRef<{ x: number; t: number; vx: number }>({ x: 0, t: 0, vx: 0 });
  const cardRef = useRef<HTMLDivElement>(null);
  const exitTimerRef = useRef<number | null>(null);
  const idleTimerRef = useRef<number | null>(null);

  const maxRotation = reduceMotion ? 0 : MAX_ROTATION_DEG;
  const dragProgress = Math.min(1, Math.abs(offsetX) / SWIPE_THRESHOLD_PX);
  const rotation = (offsetX / SWIPE_THRESHOLD_PX) * maxRotation;
  const trueOpacity = offsetX > 0 ? dragProgress : 0;
  const falseOpacity = offsetX < 0 ? dragProgress : 0;
  const stampScale = 0.72 + dragProgress * 0.28;
  const isInteractive = !disabled && exitSide === null;

  const clearExitTimer = useCallback(() => {
    if (exitTimerRef.current !== null) {
      window.clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }
  }, []);

  const clearIdleTimer = useCallback(() => {
    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
  }, []);

  const resetCard = useCallback(() => {
    clearExitTimer();
    clearIdleTimer();
    setOffsetX(0);
    setIsDragging(false);
    setExitSide(null);
    setIsSnapping(false);
    setStackPromote(false);
    setActionPulse(null);
    setReadyForIdle(false);
    idleTimerRef.current = window.setTimeout(() => {
      setReadyForIdle(true);
    }, 560);
  }, [clearExitTimer, clearIdleTimer]);

  useEffect(() => {
    resetCard();
  }, [resetToken, resetCard]);

  useEffect(() => {
    return () => {
      clearExitTimer();
      clearIdleTimer();
    };
  }, [clearExitTimer, clearIdleTimer]);

  const cardAnimationClass =
    isDragging || isSnapping || exitSide !== null
      ? ""
      : !readyForIdle
        ? "motion-safe:animate-[swipe-card-enter_0.55s_cubic-bezier(0.16,1,0.3,1)]"
        : "";

  const flyOff = useCallback(
    (action: SwipeAction) => {
      if (!isInteractive) return;
      const direction = action === "known" ? 1 : -1;

      buzz();
      setActionPulse(action);
      setIsDragging(false);
      setIsSnapping(false);
      setStackPromote(true);
      setExitSide(direction === 1 ? "right" : "left");
      setOffsetX(direction * (reduceMotion ? 0 : 560));

      exitTimerRef.current = window.setTimeout(
        () => {
          onSwipe(action);
          resetCard();
        },
        reduceMotion ? 120 : FLY_OFF_MS,
      );
    },
    [isInteractive, onSwipe, reduceMotion, resetCard],
  );

  useEffect(() => {
    if (!keyboard || !isInteractive) return;
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      // Typing in a field elsewhere on the page must not swipe the card.
      if (target?.closest("input, textarea, select, [contenteditable='true']")) return;
      if (event.key === "ArrowRight") {
        event.preventDefault();
        flyOff("known");
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        flyOff("unknown");
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [flyOff, isInteractive, keyboard]);

  const handlePointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (!isInteractive) return;
      // Mouse: left button only.
      if (event.pointerType === "mouse" && event.button !== 0) return;
      try {
        cardRef.current?.setPointerCapture(event.pointerId);
      } catch {
        // Capture can be refused (e.g. the pointer is already gone); the drag
        // still works while the pointer stays over the card.
      }
      startXRef.current = event.clientX - offsetX;
      lastMoveRef.current = { x: event.clientX, t: event.timeStamp, vx: 0 };
      setIsSnapping(false);
      setIsDragging(true);
    },
    [isInteractive, offsetX],
  );

  const handlePointerMove = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (!isDragging || exitSide !== null) return;
      const last = lastMoveRef.current;
      const dt = event.timeStamp - last.t;
      if (dt > 0) {
        // Smoothed so one jittery sample doesn't count as a flick.
        const instant = (event.clientX - last.x) / dt;
        lastMoveRef.current = {
          x: event.clientX,
          t: event.timeStamp,
          vx: last.vx * 0.6 + instant * 0.4,
        };
      }
      setOffsetX(event.clientX - startXRef.current);
    },
    [exitSide, isDragging],
  );

  const finishDrag = useCallback(() => {
    if (!isDragging || exitSide !== null) return;
    setIsDragging(false);

    const velocity = lastMoveRef.current.vx;
    const flickRight = velocity > FLICK_VELOCITY_PX_PER_MS && offsetX > FLICK_MIN_DISTANCE_PX;
    const flickLeft = velocity < -FLICK_VELOCITY_PX_PER_MS && offsetX < -FLICK_MIN_DISTANCE_PX;

    if (offsetX > SWIPE_THRESHOLD_PX || flickRight) {
      flyOff("known");
      return;
    }
    if (offsetX < -SWIPE_THRESHOLD_PX || flickLeft) {
      flyOff("unknown");
      return;
    }

    setIsSnapping(true);
    setOffsetX(0);
    window.setTimeout(() => {
      setIsSnapping(false);
    }, 520);
  }, [exitSide, flyOff, isDragging, offsetX]);

  const cardTransform = `translateX(${String(offsetX)}px) rotate(${String(rotation)}deg)`;

  const cardTransition =
    exitSide !== null
      ? `transform ${reduceMotion ? "0s" : `${String(FLY_OFF_MS)}ms`} ${EXIT_EASING}`
      : isSnapping
        ? `transform ${reduceMotion ? "0s" : "0.52s"} ${SPRING_EASING}`
        : isDragging
          ? "none"
          : "transform 0.2s ease-out";

  const actionButtonBase =
    "group relative inline-flex h-16 w-16 items-center justify-center rounded-full border-2 transition-[transform,box-shadow,background-color] duration-200 disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[var(--swipe-accent)] motion-safe:hover:scale-105 motion-safe:active:scale-95";

  return (
    <div className="space-y-6" style={TONE_VARS[tone]}>
      <p className="mx-auto max-w-sm text-center text-sm leading-relaxed text-[var(--swipe-muted)]">
        Is it true? Swipe <span className="font-semibold text-[var(--swipe-true)]">right</span> for
        true, <span className="font-semibold text-[var(--swipe-false)]">left</span> for false.
      </p>

      <div className="relative mx-auto w-full max-w-[360px] px-2">
        <div className="relative h-[340px] select-none touch-pan-y sm:h-[360px]">
          <StackCard depth={2} isPromoting={stackPromote} />
          <StackCard depth={1} isPromoting={stackPromote} />

          <div
            className={`absolute inset-x-0 top-0 z-10 h-full ${cardAnimationClass}`}
            style={{
              opacity: exitSide !== null ? 0 : 1,
              transition:
                exitSide !== null
                  ? `opacity ${reduceMotion ? "0.12s" : "0.3s"} ease-out`
                  : undefined,
            }}
          >
            <div
              ref={cardRef}
              role="group"
              aria-roledescription="swipe card"
              aria-label={`True or false: ${stem}`}
              aria-disabled={disabled}
              data-testid="swipe-card"
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={finishDrag}
              onPointerCancel={finishDrag}
              className={`relative flex h-full touch-none flex-col overflow-hidden rounded-[24px] border bg-[var(--swipe-surface)] shadow-[0_20px_48px_color-mix(in_srgb,var(--swipe-text)_14%,transparent)] ${
                disabled ? "cursor-not-allowed opacity-60" : "cursor-grab active:cursor-grabbing"
              }`}
              style={{
                transform: cardTransform,
                transition: cardTransition,
                borderColor:
                  trueOpacity > 0
                    ? `color-mix(in srgb, var(--swipe-true) ${String(Math.round(trueOpacity * 70))}%, var(--swipe-border))`
                    : falseOpacity > 0
                      ? `color-mix(in srgb, var(--swipe-false) ${String(Math.round(falseOpacity * 70))}%, var(--swipe-border))`
                      : "var(--swipe-border)",
              }}
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{
                  opacity: trueOpacity * 0.5,
                  background:
                    "radial-gradient(circle at 85% 20%, color-mix(in srgb, var(--swipe-true) 30%, transparent), transparent 55%)",
                }}
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{
                  opacity: falseOpacity * 0.5,
                  background:
                    "radial-gradient(circle at 15% 20%, color-mix(in srgb, var(--swipe-false) 30%, transparent), transparent 55%)",
                }}
              />

              <div
                aria-hidden="true"
                className="pointer-events-none absolute left-5 top-16 origin-center rounded-md border-[3px] border-[var(--swipe-false)] px-3 py-1 text-[1.6rem] font-black uppercase leading-none tracking-[0.14em] text-[var(--swipe-false)]"
                style={{
                  opacity: falseOpacity,
                  transform: `rotate(-14deg) scale(${String(stampScale)})`,
                }}
              >
                False
              </div>
              <div
                aria-hidden="true"
                className="pointer-events-none absolute right-5 top-16 origin-center rounded-md border-[3px] border-[var(--swipe-true)] px-3 py-1 text-[1.6rem] font-black uppercase leading-none tracking-[0.14em] text-[var(--swipe-true)]"
                style={{
                  opacity: trueOpacity,
                  transform: `rotate(14deg) scale(${String(stampScale)})`,
                }}
              >
                True
              </div>

              <div className="relative z-10 flex flex-1 flex-col px-6 pb-5 pt-6">
                <span className="self-start rounded-full border border-[color-mix(in_srgb,var(--swipe-accent)_35%,var(--swipe-border))] bg-[color-mix(in_srgb,var(--swipe-accent)_10%,var(--swipe-surface))] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.16em] text-[var(--swipe-accent)]">
                  True or false?
                </span>

                <div className="flex flex-1 items-center justify-center py-4">
                  <p className="text-center text-[1.3rem] font-semibold leading-snug tracking-tight text-[var(--swipe-text)] sm:text-[1.4rem]">
                    {stem}
                  </p>
                </div>

                <div
                  aria-hidden="true"
                  className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wide"
                >
                  <span
                    className={
                      falseOpacity > 0.35
                        ? "text-[var(--swipe-false)]"
                        : "text-[var(--swipe-muted)] opacity-60"
                    }
                  >
                    ← False
                  </span>
                  <span
                    className={
                      trueOpacity > 0.35
                        ? "text-[var(--swipe-true)]"
                        : "text-[var(--swipe-muted)] opacity-60"
                    }
                  >
                    True →
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="flex items-start justify-center gap-12">
        <div className="flex flex-col items-center gap-1.5">
          <button
            type="button"
            disabled={!isInteractive}
            aria-label="False"
            data-testid="swipe-false-button"
            onClick={() => {
              flyOff("unknown");
            }}
            className={`${actionButtonBase} border-[color-mix(in_srgb,var(--swipe-false)_45%,var(--swipe-border))] bg-[color-mix(in_srgb,var(--swipe-false)_10%,var(--swipe-surface))] text-[var(--swipe-false)] shadow-[0_10px_28px_color-mix(in_srgb,var(--swipe-false)_18%,transparent)] hover:bg-[color-mix(in_srgb,var(--swipe-false)_16%,var(--swipe-surface))] ${
              actionPulse === "unknown"
                ? "motion-safe:animate-[swipe-action-pop_0.35s_ease-out]"
                : ""
            }`}
          >
            <X className="h-7 w-7" strokeWidth={2.5} aria-hidden="true" />
          </button>
          <span aria-hidden="true" className="text-xs font-semibold text-[var(--swipe-muted)]">
            False
          </span>
        </div>

        <div className="flex flex-col items-center gap-1.5">
          <button
            type="button"
            disabled={!isInteractive}
            aria-label="True"
            data-testid="swipe-true-button"
            onClick={() => {
              flyOff("known");
            }}
            className={`${actionButtonBase} border-[color-mix(in_srgb,var(--swipe-true)_45%,var(--swipe-border))] bg-[color-mix(in_srgb,var(--swipe-true)_10%,var(--swipe-surface))] text-[var(--swipe-true)] shadow-[0_10px_28px_color-mix(in_srgb,var(--swipe-true)_18%,transparent)] hover:bg-[color-mix(in_srgb,var(--swipe-true)_16%,var(--swipe-surface))] ${
              actionPulse === "known" ? "motion-safe:animate-[swipe-action-pop_0.35s_ease-out]" : ""
            }`}
          >
            <Check className="h-7 w-7" strokeWidth={2.5} aria-hidden="true" />
          </button>
          <span aria-hidden="true" className="text-xs font-semibold text-[var(--swipe-muted)]">
            True
          </span>
        </div>
      </div>

      {keyboard ? (
        <p className="hidden text-center text-xs text-[var(--swipe-muted)] sm:block">
          Or press <kbd className="rounded border border-[var(--swipe-border)] px-1">←</kbd> for
          false, <kbd className="rounded border border-[var(--swipe-border)] px-1">→</kbd> for true.
        </p>
      ) : null}
    </div>
  );
}
