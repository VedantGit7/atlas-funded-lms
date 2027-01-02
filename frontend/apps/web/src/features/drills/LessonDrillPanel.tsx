"use client";

import { useCallback, useEffect, useRef, useState, type SyntheticEvent } from "react";
import { CheckCircle2, CircleX, RotateCcw, Target } from "lucide-react";
import type {
  DrillActionBody,
  DrillActionResponse,
  LearnerDrill,
  LearnerDrillResponse,
} from "@atlas/contracts/drills/drills.schemas";
import { ClientApiError, clientApi } from "../../lib/client-api";
import { useOptionalLessonProgress } from "../lessons/lesson-progress-context";
import { CandleChart, type ChartLine } from "../trading-competitions/CandleChart";
import {
  lots as formatLots,
  price as formatPrice,
  profitTone,
  virtualMoney,
} from "../trading-competitions/competition-format";

const TICK_MS = 1500;
const cardClass = "rounded-2xl border border-border bg-card";
const fieldClass =
  "h-10 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground outline-none focus:border-primary disabled:opacity-60";

function readPrice(text: string): number | null | "invalid" {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const value = Number(trimmed);
  return Number.isFinite(value) && value > 0 ? value : "invalid";
}

function minutesLeft(second: number, total: number): string {
  const left = Math.max(0, Math.ceil((total - second) / 60));
  return `${String(left)} market ${left === 1 ? "minute" : "minutes"} left`;
}

/**
 * A lesson's trading drill (competitor plan #13): the task, a short simulated
 * gold market, and an order ticket. The server fills every order from its own
 * prices and checks it against the drill's rules; the market only moves while
 * this panel is open, so the learner can leave and pick it up again.
 */
export function LessonDrillPanel({ lessonId }: { lessonId: string }) {
  const [drill, setDrill] = useState<LearnerDrill | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "error" | "ok"; text: string } | null>(null);
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [lotsText, setLotsText] = useState("0.10");
  const [stopText, setStopText] = useState("");
  const [targetText, setTargetText] = useState("");
  const inFlight = useRef(false);
  const lessonProgress = useOptionalLessonProgress();
  const setDrillGate = lessonProgress?.setDrillGate;
  const completedByDrill = lessonProgress?.completedByDrill;
  const lessonDone = lessonProgress?.progress.status === "completed";

  // A drill that completes the lesson takes the place of "Mark complete".
  const gate = drill?.completesLesson === true;
  useEffect(() => {
    setDrillGate?.(gate);
    return () => setDrillGate?.(false);
  }, [gate, setDrillGate]);

  useEffect(() => {
    let cancelled = false;
    clientApi
      .get<LearnerDrillResponse>(`/api/v1/lessons/${encodeURIComponent(lessonId)}/drill`)
      .then((response) => {
        if (!cancelled) setDrill(response.data);
      })
      .catch(() => {
        if (!cancelled) setDrill(null);
      })
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [lessonId]);

  const act = useCallback(
    async (body: DrillActionBody, quiet = false): Promise<DrillActionResponse | null> => {
      if (inFlight.current && quiet) return null;
      inFlight.current = true;
      try {
        const response = await clientApi.post<DrillActionResponse>(
          `/api/v1/lessons/${encodeURIComponent(lessonId)}/drill`,
          body,
          `drill-${body.action}`,
          { silent: true },
        );
        setDrill(response.data.drill);
        if (response.data.lessonCompleted) completedByDrill?.();
        return response;
      } catch (caught) {
        if (!quiet) {
          setMessage({
            tone: "error",
            text:
              caught instanceof ClientApiError ? caught.message : "That didn't work. Try again.",
          });
        }
        return null;
      } finally {
        inFlight.current = false;
      }
    },
    [completedByDrill, lessonId],
  );

  const attempt = drill?.attempt ?? null;
  const running =
    attempt !== null && attempt.status !== "ENDED" && attempt.second < attempt.totalSeconds;

  // Keep the market moving while the drill is open and the tab is in view.
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void act({ action: "tick" }, true);
    }, TICK_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, [running, act]);

  if (!loaded || !drill) return null;

  const start = async () => {
    setBusy(true);
    setMessage(null);
    await act({ action: "start" });
    setBusy(false);
  };

  const submit = async (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    setMessage(null);
    const lotsValue = Math.round(Number(lotsText) * 100) / 100;
    const stop = readPrice(stopText);
    const target = readPrice(targetText);
    if (!Number.isFinite(lotsValue) || lotsValue < 0.01) {
      setMessage({ tone: "error", text: "Enter a size of at least 0.01 lots." });
      return;
    }
    if (stop === "invalid" || target === "invalid") {
      setMessage({ tone: "error", text: "Enter prices as numbers above zero." });
      return;
    }
    setBusy(true);
    const response = await act({
      action: "order",
      side,
      lots: lotsValue,
      stopLoss: stop,
      takeProfit: target,
    });
    setBusy(false);
    if (response?.data.rejection) setMessage({ tone: "error", text: response.data.rejection });
    else if (response) {
      setMessage({
        tone: "ok",
        text: `${side === "buy" ? "Bought" : "Sold"} ${formatLots(lotsValue)} lots. See the checks below.`,
      });
    }
  };

  const close = async (positionId: string) => {
    setBusy(true);
    setMessage(null);
    const response = await act({ action: "close", positionId });
    setBusy(false);
    if (response?.data.rejection) setMessage({ tone: "error", text: response.data.rejection });
  };

  const lines: ChartLine[] = [];
  if (attempt?.quote) lines.push({ value: attempt.quote.bid, label: "Sell", tone: "quote" });
  for (const position of attempt?.positions ?? []) {
    lines.push({
      value: position.entryPrice,
      label: `${position.side === "buy" ? "Buy" : "Sell"} entry`,
      tone: "entry",
    });
    if (position.stopLoss !== null)
      lines.push({ value: position.stopLoss, label: "Stop", tone: "stop" });
    if (position.takeProfit !== null)
      lines.push({ value: position.takeProfit, label: "Target", tone: "target" });
  }
  const sideButton = (value: "buy" | "sell") =>
    `h-full rounded-md text-sm font-bold transition-colors ${
      side === value
        ? value === "buy"
          ? "bg-success text-success-foreground"
          : "bg-destructive text-destructive-foreground"
        : "text-muted-foreground hover:text-foreground"
    }`;

  return (
    <section className={`${cardClass} space-y-5 p-5`} aria-labelledby="lesson-drill-heading">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary">
            <Target className="h-3.5 w-3.5" aria-hidden="true" />
            Trading drill
          </p>
          <h2 id="lesson-drill-heading" className="mt-1 text-lg font-bold text-foreground">
            {drill.title}
          </h2>
          <p className="mt-1 max-w-[65ch] whitespace-pre-line text-sm text-muted-foreground">
            {drill.task}
          </p>
        </div>
        {attempt?.passedAt ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-success/15 px-3 py-1 text-xs font-semibold text-success-text">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            Passed
          </span>
        ) : null}
      </header>

      {drill.checklist.length > 0 ? (
        <div>
          <p className="text-sm font-semibold text-foreground">
            {drill.goal === "close_in_profit"
              ? "Each order is checked for this, and the trade must then close in profit:"
              : "Each order is checked for this:"}
          </p>
          <ul className="mt-2 grid gap-1.5 text-sm text-foreground sm:grid-cols-2">
            {drill.checklist.map((line) => (
              <li key={line} className="flex gap-2">
                <span
                  aria-hidden="true"
                  className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-primary"
                />
                {line}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {!attempt ? (
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={busy}
            onClick={() => void start()}
            className="rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-transform active:scale-[0.98] disabled:opacity-60"
          >
            {busy ? "Opening…" : "Start the drill"}
          </button>
          <p className="text-xs text-muted-foreground">
            Virtual {virtualMoney(drill.startingBalance)} account. Prices are simulated for
            practice.
          </p>
        </div>
      ) : (
        <>
          {attempt.status === "ENDED" ? (
            <p
              role="status"
              className="flex items-center gap-2 rounded-xl bg-muted px-4 py-3 text-sm text-foreground"
            >
              <CircleX className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              {attempt.passedAt
                ? "This try's market has ended. You passed this drill before."
                : "This try's market ended before the drill was passed. Start again for a new market."}
            </p>
          ) : attempt.status === "PASSED" ? (
            <p
              role="status"
              className="flex items-center gap-2 rounded-xl bg-success/10 px-4 py-3 text-sm text-foreground"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0 text-success" aria-hidden="true" />
              {drill.completesLesson
                ? lessonDone
                  ? "Drill passed, and the lesson is complete. Keep practising here if you like."
                  : "Drill passed. Keep practising here if you like."
                : "Drill passed. Keep practising here, or mark the lesson complete when you are ready."}
            </p>
          ) : null}

          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_260px]">
            <div className="min-w-0 space-y-2">
              <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
                <div>
                  <dt className="text-xs text-muted-foreground">Sell</dt>
                  <dd className="font-semibold tabular-nums text-foreground">
                    {formatPrice(attempt.quote?.bid ?? null)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Buy</dt>
                  <dd className="font-semibold tabular-nums text-foreground">
                    {formatPrice(attempt.quote?.ask ?? null)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Balance</dt>
                  <dd className="font-semibold tabular-nums text-foreground">
                    {virtualMoney(attempt.balance)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Equity</dt>
                  <dd
                    className={`font-semibold tabular-nums ${profitTone(attempt.equity - attempt.balance)}`}
                  >
                    {virtualMoney(attempt.equity)}
                  </dd>
                </div>
              </dl>
              {attempt.candles.length > 0 ? (
                <CandleChart
                  candles={attempt.candles}
                  lines={lines}
                  height={260}
                  label="Simulated gold price, one-minute candles"
                />
              ) : (
                <div className="flex h-[260px] items-center justify-center rounded-xl bg-muted text-sm text-muted-foreground">
                  The chart fills in as the market runs.
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>
                  {minutesLeft(attempt.second, attempt.totalSeconds)}. Runs at{" "}
                  {String(attempt.speed)}x and stops while you are away.
                </span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void start()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1 font-medium text-foreground hover:bg-muted disabled:opacity-60"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  Start again
                </button>
              </div>
              <div
                className="h-1.5 overflow-hidden rounded-full bg-muted"
                role="progressbar"
                aria-label="Drill market time used"
                aria-valuemin={0}
                aria-valuemax={attempt.totalSeconds}
                aria-valuenow={attempt.second}
              >
                <div
                  className="h-full bg-primary transition-[width] duration-500 motion-reduce:transition-none"
                  style={{
                    width: `${String(Math.min(100, (attempt.second / attempt.totalSeconds) * 100))}%`,
                  }}
                />
              </div>
            </div>

            <form
              className="flex flex-col gap-3"
              onSubmit={(event) => void submit(event)}
              aria-label="Drill order"
              noValidate
            >
              <div
                className="grid h-10 grid-cols-2 gap-1 rounded-lg border border-border p-1"
                role="group"
                aria-label="Buy or sell"
              >
                <button
                  type="button"
                  className={sideButton("buy")}
                  aria-pressed={side === "buy"}
                  onClick={() => {
                    setSide("buy");
                  }}
                >
                  Buy
                </button>
                <button
                  type="button"
                  className={sideButton("sell")}
                  aria-pressed={side === "sell"}
                  onClick={() => {
                    setSide("sell");
                  }}
                >
                  Sell
                </button>
              </div>
              <label className="block text-sm">
                <span className="mb-1 block font-medium text-foreground">Size (lots)</span>
                <input
                  className={fieldClass}
                  inputMode="decimal"
                  value={lotsText}
                  onChange={(e) => {
                    setLotsText(e.target.value);
                  }}
                />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block font-medium text-foreground">Stop loss</span>
                <input
                  className={fieldClass}
                  inputMode="decimal"
                  placeholder="Price"
                  value={stopText}
                  onChange={(e) => {
                    setStopText(e.target.value);
                  }}
                />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block font-medium text-foreground">Take profit</span>
                <input
                  className={fieldClass}
                  inputMode="decimal"
                  placeholder="Price"
                  value={targetText}
                  onChange={(e) => {
                    setTargetText(e.target.value);
                  }}
                />
              </label>
              <button
                type="submit"
                disabled={busy || !running}
                className={`h-10 rounded-lg text-sm font-bold transition-transform active:scale-[0.98] disabled:opacity-60 ${
                  side === "buy"
                    ? "bg-success text-success-foreground"
                    : "bg-destructive text-destructive-foreground"
                }`}
              >
                {busy ? "Sending…" : side === "buy" ? "Place buy" : "Place sell"}
              </button>
              {message ? (
                <p
                  role={message.tone === "error" ? "alert" : "status"}
                  className={`text-sm ${message.tone === "error" ? "text-destructive" : "text-foreground"}`}
                >
                  {message.text}
                </p>
              ) : null}
            </form>
          </div>

          {attempt.lastChecks ? (
            <div aria-live="polite">
              <p className="text-sm font-semibold text-foreground">
                {attempt.lastChecks.passed
                  ? "Your last order met every check"
                  : "Your last order missed a check"}
              </p>
              <ul className="mt-2 space-y-1.5">
                {attempt.lastChecks.results.map((result) => (
                  <li key={result.key} className="flex items-start gap-2 text-sm">
                    {result.passed ? (
                      <CheckCircle2
                        className="mt-0.5 h-4 w-4 shrink-0 text-success"
                        aria-label="Passed"
                      />
                    ) : (
                      <CircleX
                        className="mt-0.5 h-4 w-4 shrink-0 text-destructive"
                        aria-label="Missed"
                      />
                    )}
                    <span className="text-foreground">
                      {result.label}
                      {result.detail ? (
                        <span className="text-muted-foreground">. {result.detail}</span>
                      ) : null}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {attempt.positions.length > 0 ? (
            <div>
              <p className="text-sm font-semibold text-foreground">Open trades</p>
              <ul className="mt-2 divide-y divide-border rounded-xl border border-border">
                {attempt.positions.map((position) => (
                  <li
                    key={position.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm"
                  >
                    <span className="text-foreground">
                      {position.side === "buy" ? "Buy" : "Sell"} {formatLots(position.lots)} at{" "}
                      {formatPrice(position.entryPrice)}
                      <span className="text-muted-foreground">
                        {" "}
                        (stop {formatPrice(position.stopLoss)}, target{" "}
                        {formatPrice(position.takeProfit)})
                      </span>
                    </span>
                    <span className="flex items-center gap-3">
                      <span className={`tabular-nums ${profitTone(position.profit)}`}>
                        {virtualMoney(position.profit, true)}
                      </span>
                      <button
                        type="button"
                        disabled={busy || !running}
                        onClick={() => void close(position.id)}
                        className="rounded-lg border border-border px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-60"
                      >
                        Close
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {attempt.closedTrades.length > 0 ? (
            <details className="text-sm">
              <summary className="cursor-pointer font-semibold text-foreground">
                Closed trades
              </summary>
              <ul className="mt-2 space-y-1 text-muted-foreground">
                {attempt.closedTrades.map((trade) => (
                  <li key={trade.id}>
                    {trade.side === "buy" ? "Buy" : "Sell"} {formatLots(trade.lots)},{" "}
                    {formatPrice(trade.entryPrice)} to {formatPrice(trade.exitPrice)}:{" "}
                    <span className={profitTone(trade.profit)}>
                      {virtualMoney(trade.profit, true)}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </>
      )}
    </section>
  );
}
