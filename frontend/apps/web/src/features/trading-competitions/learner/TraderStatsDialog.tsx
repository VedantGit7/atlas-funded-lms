"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Award, X } from "lucide-react";
import { formatNumber } from "../../../lib/format/academy-format";
import { getTraderStats } from "../competition-api";
import {
  PARTICIPANT_STATUS_LABELS,
  awardTitle,
  holdTime,
  maybeMoney,
  ordinal,
  plainPercent,
  profitTone,
  signedPercent,
} from "../competition-format";
import type { TraderStats } from "../competition-types";

type Load =
  | { state: "loading" }
  | { state: "ready"; stats: TraderStats }
  | { state: "error"; message: string };

function Figure({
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
    <div className="rounded-xl border border-border bg-background p-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={`m-0 mt-1 text-base font-bold tabular-nums ${tone}`}>{value}</dd>
      {hint ? <p className="m-0 mt-0.5 text-[11px] text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

function StatsBody({ stats }: { stats: TraderStats }) {
  const counts = (value: number | null) => (value === null ? "-" : formatNumber(value));
  const sideMix =
    stats.buyShare === null
      ? "-"
      : stats.buyShare >= 100
        ? "All buys"
        : stats.buyShare <= 0
          ? "All sells"
          : `${plainPercent(stats.buyShare, 0)} buys`;
  return (
    <div className="flex flex-col gap-5">
      <section aria-label="Result" className="flex flex-col gap-2">
        <dl className="m-0 grid grid-cols-2 gap-2 sm:grid-cols-3">
          <Figure label="Starting balance" value={maybeMoney(stats.startingBalance)} />
          <Figure label="Balance now" value={maybeMoney(stats.equity)} />
          <Figure
            label="Return"
            value={signedPercent(stats.returnPercent)}
            tone={profitTone(stats.returnPercent)}
          />
          <Figure label="Worst drop" value={plainPercent(stats.maxDrawdownPercent, 2)} />
          <Figure label="Trades" value={counts(stats.trades)} />
          <Figure
            label="Win rate"
            value={stats.winRate === null ? "-" : plainPercent(stats.winRate, 0)}
          />
        </dl>
      </section>
      {stats.trades === 0 || stats.trades === null ? (
        <p className="m-0 text-sm text-muted-foreground">
          No closed trades yet, so there is no trading style to show.
        </p>
      ) : stats.averageHoldMinutes === null ? null : (
        <section aria-labelledby="style-heading" className="flex flex-col gap-2">
          <h3 id="style-heading" className="m-0 text-sm font-bold text-foreground">
            How they traded
          </h3>
          <dl className="m-0 grid grid-cols-2 gap-2 sm:grid-cols-3">
            <Figure
              label="Average win"
              value={maybeMoney(stats.averageWin)}
              tone={profitTone(stats.averageWin)}
            />
            <Figure
              label="Average loss"
              value={maybeMoney(stats.averageLoss)}
              tone={profitTone(stats.averageLoss)}
            />
            <Figure label="Average time in a trade" value={holdTime(stats.averageHoldMinutes)} />
            <Figure
              label="Best trade"
              value={maybeMoney(stats.bestTrade, true)}
              tone={profitTone(stats.bestTrade)}
            />
            <Figure
              label="Worst trade"
              value={maybeMoney(stats.worstTrade, true)}
              tone={profitTone(stats.worstTrade)}
            />
            <Figure label="Trading days" value={counts(stats.tradingDays)} />
            <Figure
              label="Longest winning run"
              value={counts(stats.longestWinStreak)}
              hint="Winning trades in a row"
            />
            <Figure
              label="Longest losing run"
              value={counts(stats.longestLossStreak)}
              hint="Losing trades in a row"
            />
            <Figure label="Buys and sells" value={sideMix} />
          </dl>
        </section>
      )}
      {stats.disciplineScore !== null ? (
        <p className="m-0 rounded-xl border border-border bg-muted/40 p-3 text-sm text-foreground">
          Discipline score:{" "}
          <span className="font-bold tabular-nums">
            {formatNumber(stats.disciplineScore, { maximumFractionDigits: 0 })} / 100
          </span>
          <span className="block text-xs text-muted-foreground">
            How well they kept to their risk and trading plan, from the behaviour report.
          </span>
        </p>
      ) : null}
      {stats.awards.length > 0 ? (
        <section aria-labelledby="awards-heading" className="flex flex-col gap-2">
          <h3 id="awards-heading" className="m-0 text-sm font-bold text-foreground">
            Awards
          </h3>
          <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
            {stats.awards.map((award) => (
              <li
                key={`${award.key}-${String(award.place)}`}
                className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-xs font-semibold text-primary"
              >
                <Award className="h-3.5 w-3.5" aria-hidden="true" />
                {awardTitle(award.key, award.place)}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

/** One trader's figures, opened from their leaderboard row. */
export function TraderStatsDialog({
  competitionId,
  participantId,
  name,
  onClose,
}: {
  competitionId: string;
  participantId: string;
  name: string;
  onClose: () => void;
}) {
  const headingId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  const [load, setLoad] = useState<Load>({ state: "loading" });

  useEffect(() => {
    let active = true;
    getTraderStats(competitionId, participantId)
      .then((response) => {
        if (active) setLoad({ state: "ready", stats: response.data });
      })
      .catch((error: unknown) => {
        if (active) {
          setLoad({
            state: "error",
            message: error instanceof Error ? error.message : "These stats could not be loaded.",
          });
        }
      });
    return () => {
      active = false;
    };
  }, [competitionId, participantId]);

  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = overflow;
      previouslyFocused?.focus();
    };
  }, [onClose]);

  const stats = load.state === "ready" ? load.stats : null;
  return (
    <div className="fixed inset-0 z-[100] flex items-end justify-center p-0 sm:items-center sm:p-4">
      <button
        type="button"
        aria-label="Close"
        tabIndex={-1}
        className="absolute inset-0 bg-black/50 backdrop-blur-sm motion-safe:animate-[admin-fade-in_0.15s_ease-out]"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        className="relative z-10 max-h-[90dvh] w-full max-w-xl overflow-y-auto rounded-t-2xl border border-border bg-card p-5 shadow-2xl sm:rounded-2xl sm:p-6 motion-safe:animate-[admin-dialog-in_0.2s_cubic-bezier(0.16,1,0.3,1)]"
      >
        <button
          ref={closeRef}
          type="button"
          aria-label="Close"
          onClick={onClose}
          className="absolute right-4 top-4 rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="h-[18px] w-[18px]" aria-hidden="true" />
        </button>
        <div className="mb-5 flex items-baseline gap-3 pr-10">
          {stats?.rank ? (
            <span className="text-4xl font-black tabular-nums tracking-tight text-foreground">
              {ordinal(stats.rank)}
            </span>
          ) : stats ? (
            <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-semibold text-muted-foreground">
              No rank yet
            </span>
          ) : null}
          <div className="min-w-0">
            <h2 id={headingId} className="m-0 truncate text-lg font-bold text-foreground">
              {stats?.isMe ? `${name} (you)` : name}
            </h2>
            {stats ? (
              <p className="m-0 text-xs text-muted-foreground">
                {stats.status !== "active" && stats.status !== "registered"
                  ? PARTICIPANT_STATUS_LABELS[stats.status]
                  : stats.qualified
                    ? "Qualified for the ranking"
                    : "Not qualified for the ranking yet"}
                {stats.team ? ` · Team ${stats.team}` : ""}
              </p>
            ) : null}
          </div>
        </div>
        {load.state === "loading" ? (
          <p role="status" className="m-0 text-sm text-muted-foreground">
            Loading stats…
          </p>
        ) : load.state === "error" ? (
          <p role="alert" className="m-0 text-sm text-muted-foreground">
            {load.message}
          </p>
        ) : (
          <StatsBody stats={load.stats} />
        )}
      </div>
    </div>
  );
}
