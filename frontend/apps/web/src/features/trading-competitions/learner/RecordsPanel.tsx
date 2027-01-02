import Link from "next/link";
import { ArrowDownRight, Flame, Medal, ShieldCheck, Sigma, Target, Trophy } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { formatDateTime, formatNumber } from "../../../lib/format/academy-format";
import { plainPercent } from "../competition-format";
import type { CompetitionRecord, CompetitionRecordsResponse } from "../competition-types";

type RecordKey = CompetitionRecord["key"];

const RECORD_COPY: Record<
  RecordKey,
  { title: string; explainer: string; icon: LucideIcon; value: (value: number) => string }
> = {
  discipline_score: {
    title: "Highest discipline score",
    explainer: "The best behaviour report in one competition: risk kept in check, plan followed.",
    icon: ShieldCheck,
    value: (value) => `${formatNumber(value, { maximumFractionDigits: 0 })} / 100`,
  },
  risk_adjusted: {
    title: "Best risk-adjusted result",
    explainer: "Return divided by the worst drop along the way, in one competition.",
    icon: Target,
    value: (value) => formatNumber(value, { maximumFractionDigits: 2 }),
  },
  smallest_drop: {
    title: "Smallest worst drop in profit",
    explainer: "Finished in profit while keeping the deepest fall in the account smallest.",
    icon: ArrowDownRight,
    value: (value) => plainPercent(value, 2),
  },
  win_streak: {
    title: "Longest winning run",
    explainer: "Winning trades in a row, in one competition.",
    icon: Flame,
    value: (value) => `${formatNumber(value)} ${value === 1 ? "trade" : "trades"}`,
  },
  podium_finishes: {
    title: "Most podium finishes",
    explainer: "Top three places, added up across every competition.",
    icon: Trophy,
    value: (value) => formatNumber(value),
  },
  rule_perfect_finishes: {
    title: "Most rule-perfect finishes",
    explainer: "Competitions finished without breaking a single rule.",
    icon: Medal,
    value: (value) => formatNumber(value),
  },
  competitions_finished: {
    title: "Most competitions finished",
    explainer: "Showing up and seeing it through, competition after competition.",
    icon: Sigma,
    value: (value) => formatNumber(value),
  },
};

function RecordCard({ record }: { record: CompetitionRecord }) {
  const copy = RECORD_COPY[record.key];
  const Icon = copy.icon;
  return (
    <article
      className={`flex flex-col gap-3 rounded-2xl border bg-card p-5 ${record.isMe ? "border-primary/50" : "border-border"}`}
    >
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-warning/15 text-warning-text">
          <Icon className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h3 className="m-0 text-sm font-bold text-foreground">{copy.title}</h3>
          <p className="m-0 mt-0.5 text-xs leading-relaxed text-muted-foreground">
            {copy.explainer}
          </p>
        </div>
      </div>
      <p className="m-0 text-2xl font-bold tabular-nums tracking-tight text-foreground">
        {copy.value(record.value)}
      </p>
      <div className="mt-auto flex flex-col gap-1 text-sm">
        <p className="m-0 truncate font-semibold text-foreground">
          {record.holder}
          {record.isMe ? <span className="text-primary"> (you)</span> : null}
        </p>
        <p className="m-0 text-xs text-muted-foreground">
          {record.competitionId && record.competitionTitle ? (
            <>
              In{" "}
              <Link
                href={`/competitions/${record.competitionId}/leaderboard`}
                prefetch={false}
                className="font-semibold text-foreground hover:underline"
              >
                {record.competitionTitle}
              </Link>
              ,{" "}
              {formatDateTime(record.achievedAt, {
                day: "numeric",
                month: "short",
                year: "numeric",
              })}
            </>
          ) : (
            `Latest ${formatDateTime(record.achievedAt, { day: "numeric", month: "short", year: "numeric" })}`
          )}
        </p>
        {record.myBest !== null && !record.isMe ? (
          <p className="m-0 text-xs text-muted-foreground">
            Your best:{" "}
            <span className="font-semibold text-foreground">{copy.value(record.myBest)}</span>
          </p>
        ) : null}
      </div>
    </article>
  );
}

/** The academy's notable records from confirmed competitions. */
export function RecordsPanel({ data }: { data: CompetitionRecordsResponse["data"] }) {
  if (data.records.length === 0) {
    return (
      <div className="rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">
        Records appear once the academy confirms the results of a competition. Finish one and you
        could set the first.
      </div>
    );
  }
  return (
    <section aria-labelledby="records-heading" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id="records-heading" className="m-0 text-lg font-bold text-foreground">
          Academy records
        </h2>
        <p className="m-0 max-w-[70ch] text-sm text-muted-foreground">
          From {formatNumber(data.competitionsCounted)} confirmed{" "}
          {data.competitionsCounted === 1 ? "competition" : "competitions"}. Records reward managing
          risk and keeping to the rules, so there are none for the biggest profit.
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {data.records.map((record) => (
          <RecordCard key={record.key} record={record} />
        ))}
      </div>
    </section>
  );
}
