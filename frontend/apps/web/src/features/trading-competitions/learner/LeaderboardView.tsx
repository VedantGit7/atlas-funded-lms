"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import { ChartColumn, RefreshCw } from "lucide-react";
import { formatDateTime, formatNumber } from "../../../lib/format/academy-format";
import { getLeaderboard } from "../competition-api";
import {
  PARTICIPANT_STATUS_LABELS,
  RANKING_LABELS,
  holdTime,
  maybeMoney,
  plainPercent,
  signedPercent,
} from "../competition-format";
import type { Leaderboard, LeaderboardRow } from "../competition-types";
import { Podium } from "./Podium";
import { TeamStandings } from "./TeamStandings";
import { TraderStatsDialog } from "./TraderStatsDialog";

type Column = Leaderboard["columns"][number];

const HEADERS: Record<Column, string> = {
  rank: "Place",
  nickname: "Trader",
  score: "Score",
  return_percent: "Return",
  drawdown: "Drawdown",
  trades: "Trades",
  win_rate: "Win rate",
  rule_status: "Status",
  avg_win: "Avg win",
  avg_loss: "Avg loss",
  avg_hold: "Avg time",
  win_streak: "Best run",
  loss_streak: "Worst run",
  best_trade: "Best trade",
};

/** Header tooltips for the short column names. */
const HEADER_HINTS: Partial<Record<Column, string>> = {
  avg_hold: "Average time a trade stayed open",
  win_streak: "Longest run of winning trades in a row",
  loss_streak: "Longest run of losing trades in a row",
};

const NUMERIC = new Set<Column>([
  "score",
  "return_percent",
  "drawdown",
  "trades",
  "win_rate",
  "avg_win",
  "avg_loss",
  "avg_hold",
  "win_streak",
  "loss_streak",
  "best_trade",
]);
const AUTO_REFRESH_MS = 60_000;

function cell(row: LeaderboardRow, column: Column): string {
  switch (column) {
    case "rank":
      return row.rank === null ? "-" : String(row.rank);
    case "nickname":
      return row.isMe ? `${row.name} (you)` : row.name;
    case "score":
      return row.score === null ? "-" : formatNumber(row.score, { maximumFractionDigits: 2 });
    case "return_percent":
      return signedPercent(row.returnPercent);
    case "drawdown":
      return plainPercent(row.maxDrawdownPercent, 2);
    case "trades":
      return row.trades === null ? "-" : formatNumber(row.trades);
    case "win_rate":
      return row.winRate === null ? "-" : plainPercent(row.winRate, 0);
    case "avg_win":
      return maybeMoney(row.averageWin);
    case "avg_loss":
      return maybeMoney(row.averageLoss);
    case "avg_hold":
      return holdTime(row.averageHoldMinutes);
    case "win_streak":
      return row.longestWinStreak === null ? "-" : formatNumber(row.longestWinStreak);
    case "loss_streak":
      return row.longestLossStreak === null ? "-" : formatNumber(row.longestLossStreak);
    case "best_trade":
      return maybeMoney(row.bestTrade, true);
    case "rule_status":
      if (row.status !== "active" && row.status !== "registered") {
        return PARTICIPANT_STATUS_LABELS[row.status];
      }
      return row.qualified ? "Qualified" : "Not qualified yet";
  }
}

export function LeaderboardView({
  competitionId,
  initial,
}: {
  competitionId: string;
  initial: Leaderboard;
}) {
  const [board, setBoard] = useState(initial);
  const [refreshing, setRefreshing] = useState(false);
  const [opened, setOpened] = useState<{ participantId: string; name: string } | null>(null);
  const closeStats = useCallback(() => {
    setOpened(null);
  }, []);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      setBoard((await getLeaderboard(competitionId)).data);
    } catch {
      // Keep what is shown; the next refresh tries again.
    } finally {
      setRefreshing(false);
    }
  }, [competitionId]);

  useEffect(() => {
    if (board.status !== "live") return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, AUTO_REFRESH_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, [board.status, refresh]);

  if (board.results === "hidden") {
    return (
      <div className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">
        The academy shows the leaderboard once the competition ends. Keep trading to your plan.
      </div>
    );
  }

  const meMissing = board.me !== null && !board.rows.some((row) => row.isMe);
  return (
    <div className="flex flex-col gap-5">
      {board.results === "final" && board.podium.length > 0 ? (
        <section aria-labelledby="podium" className="flex flex-col gap-3">
          <h2 id="podium" className="m-0 text-lg font-bold text-foreground">
            Podium
          </h2>
          <Podium places={board.podium} headingId="podium" />
        </section>
      ) : null}

      {board.teams ? (
        <>
          <TeamStandings teams={board.teams} final={board.results === "final"} />
          <h2 className="m-0 text-lg font-bold text-foreground">Traders</h2>
        </>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="m-0 text-sm text-muted-foreground">
          Ranked by {RANKING_LABELS[board.rankingMethod].toLowerCase()}.
          {board.results === "provisional"
            ? " These results are provisional while the academy checks them."
            : board.results === "live"
              ? " Ranks update during the competition."
              : " These results are final."}
          {board.computedAt
            ? ` Worked out ${formatDateTime(board.computedAt, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}.`
            : ""}
        </p>
        <button
          type="button"
          onClick={() => void refresh()}
          disabled={refreshing}
          className="inline-flex h-9 items-center gap-2 rounded-lg border border-border px-3 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-60"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${refreshing ? "motion-safe:animate-spin" : ""}`}
            aria-hidden="true"
          />
          Refresh
        </button>
      </div>

      {board.rows.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">
          No ranks yet. They appear once traders have made some trades.
        </div>
      ) : (
        <div className="relative overflow-x-auto rounded-2xl border border-border bg-card">
          <table className="w-full min-w-[560px] text-sm">
            <thead>
              <tr className="text-left text-xs text-muted-foreground">
                {board.columns.map((column) => (
                  <Fragment key={column}>
                    <th
                      scope="col"
                      className={`px-4 py-3 font-medium first:pl-5 last:pr-5 ${NUMERIC.has(column) ? "text-right" : ""}`}
                    >
                      {HEADER_HINTS[column] ? (
                        <abbr title={HEADER_HINTS[column]} className="no-underline">
                          {HEADERS[column]}
                        </abbr>
                      ) : (
                        HEADERS[column]
                      )}
                    </th>
                    {column === "nickname" && board.teams ? (
                      <th scope="col" className="px-4 py-3 font-medium">
                        Team
                      </th>
                    ) : null}
                  </Fragment>
                ))}
                <th scope="col" className="px-4 py-3 pr-5 text-right font-medium">
                  <span className="sr-only">Stats</span>
                </th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {[...board.rows, ...(meMissing && board.me ? [board.me] : [])].map((row, index) => (
                <tr
                  key={row.participantId}
                  className={`border-t border-border ${row.isMe ? "bg-primary/5 font-semibold" : ""} ${meMissing && index === board.rows.length ? "border-t-2" : ""}`}
                  aria-current={row.isMe ? "true" : undefined}
                >
                  {board.columns.map((column) => (
                    <Fragment key={column}>
                      <td
                        className={`px-4 py-3 first:pl-5 last:pr-5 ${NUMERIC.has(column) ? "text-right" : ""} ${column === "rank" ? "font-bold" : ""} text-foreground`}
                      >
                        {cell(row, column)}
                      </td>
                      {column === "nickname" && board.teams ? (
                        <td className="px-4 py-3 text-foreground">{row.team ?? "-"}</td>
                      ) : null}
                    </Fragment>
                  ))}
                  <td className="px-4 py-2 pr-5 text-right">
                    <button
                      type="button"
                      onClick={() => {
                        setOpened({ participantId: row.participantId, name: row.name });
                      }}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <ChartColumn className="h-3.5 w-3.5" aria-hidden="true" />
                      Stats<span className="sr-only"> for {row.name}</span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {opened ? (
        <TraderStatsDialog
          competitionId={competitionId}
          participantId={opened.participantId}
          name={opened.name}
          onClose={closeStats}
        />
      ) : null}
    </div>
  );
}
