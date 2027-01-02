"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type SyntheticEvent } from "react";
import { Loader2, Minus, Pencil, Plus, X } from "lucide-react";
import { ClientApiError } from "../../../lib/client-api";
import { formatDateTime, formatNumber, formatTime } from "../../../lib/format/academy-format";
import { CandleChart, type ChartLine } from "../CandleChart";
import {
  closePosition,
  getMyAccount,
  modifyPosition,
  placeOrder,
  type OrderInput,
} from "../competition-api";
import {
  CLOSE_REASON_LABELS,
  PARTICIPANT_STATUS_LABELS,
  lots as formatLots,
  plainPercent,
  price,
  profitTone,
  signedPercent,
  timeLeft,
  virtualMoney,
} from "../competition-format";
import type { Account, OrderResultResponse, Position } from "../competition-types";
import { ruleLines } from "./rules-summary";

const OUNCES_PER_LOT = 100;
const OPEN_POLL_MS = 2000;
const IDLE_POLL_MS = 10_000;

const inputClass =
  "h-11 w-full rounded-lg border border-border bg-background px-3 text-sm tabular-nums text-foreground outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/25 disabled:opacity-60";
const cardClass = "rounded-2xl border border-border bg-card";

function errorText(error: unknown): string {
  if (error instanceof ClientApiError) return error.message;
  return "That didn't go through. Try again.";
}

function readPrice(text: string): number | null | "invalid" {
  const trimmed = text.trim().replace(/,/g, "");
  if (!trimmed) return null;
  const value = Number(trimmed);
  return Number.isFinite(value) && value > 0 ? value : "invalid";
}

function roundLots(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Clock on the server, so countdowns don't drift with the learner's device. */
function useServerClock(serverTime: number) {
  const offset = useRef(0);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    offset.current = serverTime - Date.now();
  }, [serverTime]);
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(Date.now() + offset.current);
    }, 1000);
    return () => {
      window.clearInterval(timer);
    };
  }, []);
  return now;
}

function Stat({
  label,
  value,
  tone = "text-foreground",
  hint,
}: {
  label: string;
  value: string;
  tone?: string;
  hint?: string;
}) {
  return (
    <div className="min-w-0 bg-card px-4 py-3">
      <dt className="truncate text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className={`m-0 mt-0.5 truncate text-lg font-bold tabular-nums ${tone}`}>{value}</dd>
      {hint ? <dd className="m-0 truncate text-xs text-muted-foreground">{hint}</dd> : null}
    </div>
  );
}

function StatusBanner({
  account,
  now,
  competitionId,
}: {
  account: Account;
  now: number;
  competitionId: string;
}) {
  const { market, status } = account;
  let text: string | null = null;
  let tone = "bg-muted text-foreground";
  if (market.phase === "before_start") {
    text = market.nextOpensAt
      ? `You're registered. Trading opens in ${timeLeft(market.nextOpensAt, now)}.`
      : "You're registered. Trading hasn't started yet.";
  } else if (market.phase === "break") {
    text = market.nextOpensAt
      ? `The market is on a break. It opens again in ${timeLeft(market.nextOpensAt, now)}.`
      : "The market is on a break.";
  } else if (market.phase === "ended") {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-muted px-4 py-3 text-sm text-foreground">
        <span>The competition has ended. Your account is final.</span>
        <span className="flex gap-3">
          <Link
            href={`/competitions/${competitionId}/leaderboard`}
            prefetch={false}
            className="font-semibold text-primary hover:underline"
          >
            Leaderboard
          </Link>
          <Link
            href={`/competitions/${competitionId}/report`}
            prefetch={false}
            className="font-semibold text-primary hover:underline"
          >
            My report
          </Link>
        </span>
      </div>
    );
  }
  if (status === "paused_for_day") {
    text = "You reached the daily loss limit, so trading is paused until the next market day.";
    tone = "bg-warning/15 text-warning-text";
  } else if (status === "removed_from_ranking") {
    text =
      "You reached a loss limit and are no longer ranked. You can keep practising, and your report still counts.";
    tone = "bg-warning/15 text-warning-text";
  } else if (status === "disqualified") {
    text =
      "Your entry was disqualified, so trading is closed. Contact the academy if you have questions.";
    tone = "bg-destructive/10 text-destructive-text";
  }
  if (!text) return null;
  return (
    <p role="status" className={`m-0 rounded-xl px-4 py-3 text-sm ${tone}`}>
      {text}
    </p>
  );
}

function OrderTicket({
  account,
  canTrade,
  onResult,
  competitionId,
}: {
  account: Account;
  canTrade: boolean;
  competitionId: string;
  onResult: (result: OrderResultResponse) => void;
}) {
  const { rules, market } = account;
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [lotsText, setLotsText] = useState("0.10");
  const [stopText, setStopText] = useState("");
  const [targetText, setTargetText] = useState("");
  const [note, setNote] = useState("");
  const [message, setMessage] = useState<{ tone: "error" | "ok"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const quote = market.quote;
  const fill = quote ? (side === "buy" ? quote.ask : quote.bid) : null;
  const lotsValue = Number(lotsText);
  const lotsValid = Number.isFinite(lotsValue) && lotsValue >= 0.01;
  const stop = readPrice(stopText);
  const target = readPrice(targetText);
  const needsStop = rules.stopLossRequired || rules.maxRiskPerTradePercent !== null;

  const risk =
    fill !== null && typeof stop === "number" && lotsValid
      ? Math.max(0, (side === "buy" ? fill - stop : stop - fill) * OUNCES_PER_LOT * lotsValue)
      : null;
  const reward =
    fill !== null && typeof target === "number" && lotsValid
      ? Math.max(0, (side === "buy" ? target - fill : fill - target) * OUNCES_PER_LOT * lotsValue)
      : null;
  const margin =
    fill !== null && lotsValid ? (fill * OUNCES_PER_LOT * lotsValue) / rules.leverage : null;
  const maxStopDistance =
    rules.maxRiskPerTradePercent !== null && lotsValid
      ? (account.equity * rules.maxRiskPerTradePercent) / 100 / (OUNCES_PER_LOT * lotsValue)
      : null;

  const step = (delta: number) => {
    const next = roundLots(Math.max(0.01, (lotsValid ? lotsValue : 0) + delta));
    setLotsText(next.toFixed(2));
  };

  const submit = async (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    setMessage(null);
    if (!lotsValid) {
      setMessage({ tone: "error", text: "Enter a size of at least 0.01 lots." });
      return;
    }
    if (stop === "invalid" || target === "invalid") {
      setMessage({ tone: "error", text: "Enter prices as numbers above zero." });
      return;
    }
    const input: OrderInput = {
      side,
      lots: roundLots(lotsValue),
      stopLoss: stop,
      takeProfit: target,
      note: note.trim() || null,
    };
    setBusy(true);
    try {
      const result = await placeOrder(competitionId, input);
      onResult(result);
      if (result.data.rejection) {
        setMessage({ tone: "error", text: result.data.rejection.message });
      } else {
        setMessage({
          tone: "ok",
          text: `${side === "buy" ? "Bought" : "Sold"} ${formatLots(input.lots)} lots.`,
        });
        setNote("");
      }
    } catch (caught) {
      setMessage({ tone: "error", text: errorText(caught) });
    } finally {
      setBusy(false);
    }
  };

  const sideButton = (value: "buy" | "sell") =>
    `h-full rounded-md text-sm font-bold transition-colors ${
      side === value
        ? value === "buy"
          ? "bg-success text-success-foreground"
          : "bg-destructive text-destructive-foreground"
        : "text-muted-foreground hover:text-foreground"
    }`;

  return (
    <form
      className={`${cardClass} flex flex-col gap-4 p-5`}
      onSubmit={(event) => void submit(event)}
      aria-label="New trade"
      noValidate
    >
      <h2 className="m-0 text-base font-bold text-foreground">New trade</h2>
      <div
        className="grid h-11 grid-cols-2 gap-1 rounded-lg border border-border p-1"
        role="group"
        aria-label="Direction"
      >
        <button
          type="button"
          className={sideButton("buy")}
          aria-pressed={side === "buy"}
          onClick={() => {
            setSide("buy");
          }}
        >
          Buy {quote ? price(quote.ask) : ""}
        </button>
        <button
          type="button"
          className={sideButton("sell")}
          aria-pressed={side === "sell"}
          onClick={() => {
            setSide("sell");
          }}
        >
          Sell {quote ? price(quote.bid) : ""}
        </button>
      </div>

      <label className="flex flex-col gap-1.5 text-sm font-medium text-foreground">
        Size (lots)
        <div className="flex gap-2">
          <button
            type="button"
            aria-label="Smaller"
            className="h-11 w-11 shrink-0 rounded-lg border border-border text-foreground hover:bg-muted"
            onClick={() => {
              step(-0.01);
            }}
          >
            <Minus className="mx-auto h-4 w-4" aria-hidden="true" />
          </button>
          <input
            className={inputClass}
            inputMode="decimal"
            aria-label="Size in lots"
            value={lotsText}
            onChange={(event) => {
              setLotsText(event.target.value);
            }}
          />
          <button
            type="button"
            aria-label="Bigger"
            className="h-11 w-11 shrink-0 rounded-lg border border-border text-foreground hover:bg-muted"
            onClick={() => {
              step(0.01);
            }}
          >
            <Plus className="mx-auto h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <span className="text-xs font-normal text-muted-foreground">
          1 lot is 100 ounces.
          {rules.maxLotsPerTrade !== null
            ? ` Up to ${formatLots(rules.maxLotsPerTrade)} lots a trade.`
            : ""}
        </span>
      </label>

      <div className="grid grid-cols-2 gap-3">
        <label className="flex flex-col gap-1.5 text-sm font-medium text-foreground">
          Stop loss{needsStop ? "" : " (optional)"}
          <input
            className={inputClass}
            inputMode="decimal"
            placeholder={fill ? price(side === "buy" ? fill - 10 : fill + 10) : ""}
            value={stopText}
            onChange={(event) => {
              setStopText(event.target.value);
            }}
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium text-foreground">
          Take profit{rules.takeProfitRequired ? "" : " (optional)"}
          <input
            className={inputClass}
            inputMode="decimal"
            placeholder={fill ? price(side === "buy" ? fill + 20 : fill - 20) : ""}
            value={targetText}
            onChange={(event) => {
              setTargetText(event.target.value);
            }}
          />
        </label>
      </div>
      {maxStopDistance !== null && fill !== null ? (
        <p className="m-0 -mt-2 text-xs text-muted-foreground">
          To stay within {formatNumber(rules.maxRiskPerTradePercent ?? 0)}% risk, put your stop no
          more than ${price(maxStopDistance)} from {price(fill)}.
        </p>
      ) : null}

      <label className="flex flex-col gap-1.5 text-sm font-medium text-foreground">
        Why this trade{rules.noteRequired ? "" : " (optional)"}
        <textarea
          className="min-h-16 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/25"
          maxLength={500}
          value={note}
          onChange={(event) => {
            setNote(event.target.value);
          }}
        />
      </label>

      <dl className="m-0 grid grid-cols-3 gap-2 rounded-lg bg-muted p-3 text-xs">
        <div>
          <dt className="text-muted-foreground">Risk</dt>
          <dd className="m-0 mt-0.5 font-bold tabular-nums text-foreground">
            {risk === null ? "-" : virtualMoney(risk)}
            {risk !== null && account.equity > 0 ? (
              <span className="block font-normal text-muted-foreground">
                {plainPercent((risk / account.equity) * 100, 2)}
              </span>
            ) : null}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Reward</dt>
          <dd className="m-0 mt-0.5 font-bold tabular-nums text-foreground">
            {reward === null ? "-" : virtualMoney(reward)}
            {reward !== null && risk ? (
              <span className="block font-normal text-muted-foreground">
                {formatNumber(reward / risk, { maximumFractionDigits: 1 })} : 1
              </span>
            ) : null}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Margin</dt>
          <dd className="m-0 mt-0.5 font-bold tabular-nums text-foreground">
            {margin === null ? "-" : virtualMoney(margin)}
          </dd>
        </div>
      </dl>

      {message ? (
        <p
          role={message.tone === "error" ? "alert" : "status"}
          className={`m-0 text-sm ${message.tone === "error" ? "text-destructive-text" : "text-success-text"}`}
        >
          {message.text}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={!canTrade || busy || !quote}
        className={`inline-flex h-12 items-center justify-center gap-2 rounded-lg px-5 text-sm font-bold disabled:opacity-50 ${
          side === "buy"
            ? "bg-success text-success-foreground"
            : "bg-destructive text-destructive-foreground"
        }`}
      >
        {busy ? <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" /> : null}
        {canTrade && fill !== null
          ? `${side === "buy" ? "Buy" : "Sell"} ${lotsValid ? formatLots(lotsValue) : ""} at ${price(fill)}`
          : "Trading is closed right now"}
      </button>
    </form>
  );
}

function PositionRow({
  position,
  account,
  canTrade,
  competitionId,
  onResult,
}: {
  position: Position;
  account: Account;
  canTrade: boolean;
  competitionId: string;
  onResult: (result: OrderResultResponse) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [stopText, setStopText] = useState(
    position.stopLoss === null ? "" : String(position.stopLoss),
  );
  const [targetText, setTargetText] = useState(
    position.takeProfit === null ? "" : String(position.takeProfit),
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"save" | "close" | null>(null);
  const exit = account.market.quote
    ? position.side === "buy"
      ? account.market.quote.bid
      : account.market.quote.ask
    : null;

  const run = async (kind: "save" | "close") => {
    setError(null);
    let request: Promise<OrderResultResponse>;
    if (kind === "close") {
      request = closePosition(competitionId, position.id);
    } else {
      const stop = readPrice(stopText);
      const target = readPrice(targetText);
      if (stop === "invalid" || target === "invalid") {
        setError("Enter prices as numbers above zero.");
        return;
      }
      request = modifyPosition(competitionId, position.id, { stopLoss: stop, takeProfit: target });
    }
    setBusy(kind);
    try {
      const result = await request;
      onResult(result);
      if (result.data.rejection) setError(result.data.rejection.message);
      else if (kind === "save") setEditing(false);
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(null);
    }
  };

  return (
    <li className="flex flex-col gap-3 px-5 py-4">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <span
          className={`rounded-md px-2 py-0.5 text-xs font-bold uppercase ${position.side === "buy" ? "bg-success/15 text-success-text" : "bg-destructive/10 text-destructive-text"}`}
        >
          {position.side === "buy" ? "Buy" : "Sell"} {formatLots(position.lots)}
        </span>
        <dl className="m-0 flex flex-wrap gap-x-5 gap-y-1 text-sm tabular-nums">
          <div className="flex gap-1.5">
            <dt className="text-muted-foreground">Entry</dt>
            <dd className="m-0 text-foreground">{price(position.entryPrice)}</dd>
          </div>
          <div className="flex gap-1.5">
            <dt className="text-muted-foreground">Now</dt>
            <dd className="m-0 text-foreground">{price(exit)}</dd>
          </div>
          <div className="flex gap-1.5">
            <dt className="text-muted-foreground">Stop</dt>
            <dd className="m-0 text-foreground">{price(position.stopLoss)}</dd>
          </div>
          <div className="flex gap-1.5">
            <dt className="text-muted-foreground">Target</dt>
            <dd className="m-0 text-foreground">{price(position.takeProfit)}</dd>
          </div>
        </dl>
        <span className={`ml-auto text-base font-bold tabular-nums ${profitTone(position.profit)}`}>
          {virtualMoney(position.profit, true)}
        </span>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={!canTrade || busy !== null}
            onClick={() => {
              setEditing((value) => !value);
            }}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-50"
            aria-expanded={editing}
          >
            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
            Stop and target
          </button>
          <button
            type="button"
            disabled={!canTrade || busy !== null}
            onClick={() => void run("close")}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-foreground px-3 text-xs font-bold text-background disabled:opacity-50"
          >
            {busy === "close" ? (
              <Loader2 className="h-3.5 w-3.5 motion-safe:animate-spin" aria-hidden="true" />
            ) : (
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            Close
          </button>
        </div>
      </div>
      {position.note ? <p className="m-0 text-xs text-muted-foreground">{position.note}</p> : null}
      {editing ? (
        <div className="flex flex-wrap items-end gap-3 motion-safe:animate-[admin-dropdown-in_0.18s_cubic-bezier(0.16,1,0.3,1)]">
          <label className="flex w-36 flex-col gap-1 text-xs font-medium text-foreground">
            Stop loss
            <input
              className={inputClass}
              inputMode="decimal"
              value={stopText}
              onChange={(event) => {
                setStopText(event.target.value);
              }}
            />
          </label>
          <label className="flex w-36 flex-col gap-1 text-xs font-medium text-foreground">
            Take profit
            <input
              className={inputClass}
              inputMode="decimal"
              value={targetText}
              onChange={(event) => {
                setTargetText(event.target.value);
              }}
            />
          </label>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void run("save")}
            className="inline-flex h-11 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-bold text-primary-foreground disabled:opacity-60"
          >
            {busy === "save" ? (
              <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" />
            ) : null}
            Save
          </button>
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="m-0 text-sm text-destructive-text">
          {error}
        </p>
      ) : null}
    </li>
  );
}

export function TradingRoom({
  competitionId,
  initialAccount,
}: {
  competitionId: string;
  initialAccount: Account;
}) {
  const [account, setAccount] = useState(initialAccount);
  const [stale, setStale] = useState(false);
  const inFlight = useRef(false);
  const now = useServerClock(account.market.serverTime);

  const refresh = useCallback(async () => {
    if (inFlight.current || document.visibilityState === "hidden") return;
    inFlight.current = true;
    try {
      const next = await getMyAccount(competitionId);
      setAccount(next.data);
      setStale(false);
    } catch {
      setStale(true);
    } finally {
      inFlight.current = false;
    }
  }, [competitionId]);

  const phase = account.market.phase;
  useEffect(() => {
    if (phase === "ended") return;
    const timer = window.setInterval(
      () => void refresh(),
      phase === "open" ? OPEN_POLL_MS : IDLE_POLL_MS,
    );
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [phase, refresh]);

  const onResult = useCallback((result: OrderResultResponse) => {
    setAccount(result.data.account);
  }, []);

  const canTrade =
    phase === "open" && (account.status === "active" || account.status === "removed_from_ranking");
  const openProfit = account.equity - account.balance;
  const totalReturn = ((account.equity - account.startingBalance) / account.startingBalance) * 100;
  const dayChange = account.equity - account.dayStartEquity;
  const dailyLimit = account.rules.dailyLossPercent;

  const lines = useMemo<ChartLine[]>(() => {
    const result: ChartLine[] = [];
    if (account.market.quote) {
      result.push({
        value: account.market.quote.bid,
        label: price(account.market.quote.bid),
        tone: "quote",
      });
    }
    for (const position of account.positions.slice(0, 6)) {
      result.push({
        value: position.entryPrice,
        label: `${position.side === "buy" ? "Buy" : "Sell"} ${formatLots(position.lots)}`,
        tone: "entry",
      });
      if (position.stopLoss !== null)
        result.push({ value: position.stopLoss, label: "Stop", tone: "stop" });
      if (position.takeProfit !== null)
        result.push({ value: position.takeProfit, label: "Target", tone: "target" });
    }
    return result;
  }, [account.market.quote, account.positions]);

  return (
    <div className="flex flex-col gap-5">
      <StatusBanner account={account} now={now} competitionId={competitionId} />

      <dl className="m-0 grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-border bg-border sm:grid-cols-3 lg:grid-cols-6">
        <Stat
          label="Equity"
          value={virtualMoney(account.equity)}
          hint={`${signedPercent(totalReturn)} overall`}
        />
        <Stat
          label="Open profit"
          value={virtualMoney(openProfit, true)}
          tone={profitTone(openProfit)}
          hint={`${formatNumber(account.positions.length)} open`}
        />
        <Stat
          label="Balance"
          value={virtualMoney(account.balance)}
          hint={`Started at ${virtualMoney(account.startingBalance)}`}
        />
        <Stat
          label="Free margin"
          value={virtualMoney(account.freeMargin)}
          hint={`${virtualMoney(account.usedMargin)} in use`}
        />
        <Stat
          label="Today"
          value={virtualMoney(dayChange, true)}
          tone={profitTone(dayChange)}
          hint={
            dailyLimit !== null
              ? `Limit -${formatNumber(dailyLimit)}% a day`
              : `Day ${formatNumber(account.day + 1)}`
          }
        />
        <Stat
          label="Deepest drawdown"
          value={plainPercent(account.maxDrawdownPercent, 2)}
          hint={
            account.rules.maxTradesPerDay !== null
              ? `${formatNumber(account.tradesToday)} of ${formatNumber(account.rules.maxTradesPerDay)} trades today`
              : `${formatNumber(account.tradesToday)} trades today`
          }
        />
      </dl>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <section className={`${cardClass} flex min-w-0 flex-col gap-3 p-5`} aria-label="Gold price">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="m-0 text-sm font-semibold text-muted-foreground">XAU/USD, simulated</p>
              <p
                className="m-0 mt-1 flex items-baseline gap-3 text-3xl font-bold tabular-nums text-foreground"
                aria-live="off"
              >
                {account.market.quote ? price(account.market.quote.mid) : "-"}
              </p>
            </div>
            <dl className="m-0 flex gap-5 text-sm tabular-nums">
              <div>
                <dt className="text-xs text-muted-foreground">Sell (bid)</dt>
                <dd className="m-0 font-bold text-foreground">
                  {price(account.market.quote?.bid ?? null)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Buy (ask)</dt>
                <dd className="m-0 font-bold text-foreground">
                  {price(account.market.quote?.ask ?? null)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Spread</dt>
                <dd className="m-0 font-bold text-foreground">${price(account.spread)}</dd>
              </div>
            </dl>
          </div>
          {account.market.candles.length > 0 ? (
            <CandleChart
              candles={account.market.candles}
              lines={lines}
              height={340}
              label="Gold price, one-minute candles"
            />
          ) : (
            <div className="flex h-[340px] items-center justify-center rounded-xl bg-muted text-sm text-muted-foreground">
              The chart starts when trading opens.
            </div>
          )}
          <p className="m-0 flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
            <span>One-minute candles. Prices are simulated for this competition.</span>
            <span aria-live="polite">
              {stale
                ? "Reconnecting…"
                : `Updated ${formatTime(account.market.serverTime, { hour: "numeric", minute: "2-digit", second: "2-digit" })}`}
            </span>
          </p>
        </section>

        {phase === "ended" ? (
          <section
            className={`${cardClass} flex flex-col gap-3 p-5`}
            aria-labelledby="final-result"
          >
            <h2 id="final-result" className="m-0 text-base font-bold text-foreground">
              Trading has finished
            </h2>
            <p className="m-0 text-sm text-muted-foreground">
              Any trades still open were closed at the final price. Your results are being reviewed,
              and ranks become final once the academy confirms them.
            </p>
            <dl className="m-0 grid grid-cols-2 gap-3">
              <div>
                <dt className="text-xs text-muted-foreground">Final equity</dt>
                <dd className="m-0 text-lg font-bold text-foreground tabular-nums">
                  {virtualMoney(account.equity)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Return</dt>
                <dd
                  className={`m-0 text-lg font-bold tabular-nums ${totalReturn >= 0 ? "text-success-text" : "text-destructive-text"}`}
                >
                  {signedPercent(totalReturn)}
                </dd>
              </div>
            </dl>
          </section>
        ) : (
          <OrderTicket
            account={account}
            canTrade={canTrade}
            onResult={onResult}
            competitionId={competitionId}
          />
        )}
      </div>

      <section className={cardClass} aria-labelledby="open-trades">
        <h2
          id="open-trades"
          className="m-0 border-b border-border px-5 py-4 text-base font-bold text-foreground"
        >
          Open trades
        </h2>
        {account.positions.length === 0 ? (
          <p className="m-0 px-5 py-6 text-sm text-muted-foreground">
            {canTrade ? "No open trades. Place one from the ticket above." : "No open trades."}
          </p>
        ) : (
          <ul className="m-0 list-none divide-y divide-border p-0">
            {account.positions.map((position) => (
              <PositionRow
                key={`${position.id}-${String(position.stopLoss)}-${String(position.takeProfit)}`}
                position={position}
                account={account}
                canTrade={canTrade}
                competitionId={competitionId}
                onResult={onResult}
              />
            ))}
          </ul>
        )}
      </section>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <section className={cardClass} aria-labelledby="recent-trades">
          <h2
            id="recent-trades"
            className="m-0 border-b border-border px-5 py-4 text-base font-bold text-foreground"
          >
            Recent closed trades
          </h2>
          {account.recentTrades.length === 0 ? (
            <p className="m-0 px-5 py-6 text-sm text-muted-foreground">
              Closed trades show up here.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-sm">
                <thead>
                  <tr className="text-left text-xs text-muted-foreground">
                    <th scope="col" className="px-5 py-2.5 font-medium">
                      Closed
                    </th>
                    <th scope="col" className="px-3 py-2.5 font-medium">
                      Trade
                    </th>
                    <th scope="col" className="px-3 py-2.5 text-right font-medium">
                      Entry
                    </th>
                    <th scope="col" className="px-3 py-2.5 text-right font-medium">
                      Exit
                    </th>
                    <th scope="col" className="px-3 py-2.5 font-medium">
                      Why it closed
                    </th>
                    <th scope="col" className="px-5 py-2.5 text-right font-medium">
                      Result
                    </th>
                  </tr>
                </thead>
                <tbody className="tabular-nums">
                  {account.recentTrades.map((trade) => (
                    <tr key={trade.id} className="border-t border-border">
                      <td className="px-5 py-2.5 text-muted-foreground">
                        {trade.closedAt
                          ? formatDateTime(trade.closedAt, {
                              day: "numeric",
                              month: "short",
                              hour: "numeric",
                              minute: "2-digit",
                            })
                          : "-"}
                      </td>
                      <td className="px-3 py-2.5 text-foreground">
                        {trade.side === "buy" ? "Buy" : "Sell"} {formatLots(trade.lots)}
                      </td>
                      <td className="px-3 py-2.5 text-right text-foreground">
                        {price(trade.entryPrice)}
                      </td>
                      <td className="px-3 py-2.5 text-right text-foreground">
                        {price(trade.exitPrice)}
                      </td>
                      <td className="px-3 py-2.5 text-muted-foreground">
                        {CLOSE_REASON_LABELS[trade.reason]}
                      </td>
                      <td
                        className={`px-5 py-2.5 text-right font-bold ${profitTone(trade.profit)}`}
                      >
                        {virtualMoney(trade.profit, true)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <details className={`${cardClass} group p-5`}>
          <summary className="cursor-pointer list-none text-base font-bold text-foreground [&::-webkit-details-marker]:hidden">
            Rules for this competition
            <span className="block text-xs font-normal text-muted-foreground">
              Trading as {account.nickname}
              {account.status === "active" || account.status === "registered"
                ? ""
                : `. ${PARTICIPANT_STATUS_LABELS[account.status]}`}
            </span>
          </summary>
          <ul className="m-0 mt-4 flex list-disc flex-col gap-1.5 pl-5 text-sm text-foreground marker:text-muted-foreground">
            {ruleLines(account.rules).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </details>
      </div>
    </div>
  );
}
