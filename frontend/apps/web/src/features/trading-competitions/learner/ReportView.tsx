import Link from "next/link";
import { Award } from "lucide-react";
import { formatNumber } from "../../../lib/format/academy-format";
import {
  FINDING_LABELS,
  FINDING_LEVEL_LABELS,
  FINDING_LEVEL_TONE,
  awardTitle,
  ordinal,
  plainPercent,
  profitTone,
  signedPercent,
  virtualMoney,
} from "../competition-format";
import type { LearnerCompetitionDetail, MyReport } from "../competition-types";
import { ReflectionForm } from "./ReflectionForm";

const noticeClass =
  "rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-warning-text";

function Metric({
  label,
  value,
  tone = "text-foreground",
  note,
}: {
  label: string;
  value: string;
  tone?: string;
  note?: string | undefined;
}) {
  return (
    <div className="bg-card px-4 py-3">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className={`m-0 mt-0.5 text-lg font-bold tabular-nums ${tone}`}>{value}</dd>
      {note ? <dd className="m-0 mt-0.5 text-xs text-muted-foreground">{note}</dd> : null}
    </div>
  );
}

const number = (value: number | null, digits = 2) =>
  value === null ? "-" : formatNumber(value, { maximumFractionDigits: digits });

export function ReportView({
  detail,
  report,
}: {
  detail: LearnerCompetitionDetail;
  report: MyReport;
}) {
  const { metrics, behaviour } = report;
  return (
    <div className="flex flex-col gap-8">
      <section className="grid gap-4 md:grid-cols-[minmax(0,1fr)_16rem]">
        <div className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-5">
          <h2 className="m-0 text-lg font-bold text-foreground">
            {report.rank !== null ? `You finished ${ordinal(report.rank)}` : "Your result"}
          </h2>
          {report.qualified ? (
            <p className="m-0 text-sm text-success-text">You met every condition to be ranked.</p>
          ) : (
            <div className="flex flex-col gap-1.5">
              <p className="m-0 text-sm text-foreground">
                You weren&apos;t ranked this time, because:
              </p>
              <ul className="m-0 flex list-disc flex-col gap-1 pl-5 text-sm text-muted-foreground">
                {report.qualificationReasons.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            </div>
          )}
          {detail.status === "review" ? (
            <p className="m-0 text-xs text-muted-foreground">
              Results are provisional until the academy confirms them.
            </p>
          ) : null}
        </div>
        <div className="flex flex-col justify-center rounded-2xl border border-border bg-card p-5">
          <p className="m-0 text-xs font-semibold text-muted-foreground">Discipline score</p>
          <p className="m-0 mt-1 text-4xl font-bold tabular-nums text-foreground">
            {behaviour.disciplineScore === null
              ? "-"
              : formatNumber(Math.round(behaviour.disciplineScore))}
            {behaviour.disciplineScore === null ? null : (
              <span className="text-base font-semibold text-muted-foreground"> / 100</span>
            )}
          </p>
          <p className="m-0 mt-1 text-xs text-muted-foreground">
            How well you kept to your risk and the rules, not how much you made.
          </p>
        </div>
      </section>

      {report.team ? (
        <section
          aria-labelledby="report-team"
          className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-5 sm:p-6"
        >
          <h2 id="report-team" className="m-0 text-lg font-bold text-foreground">
            {report.team.place !== null
              ? `${report.team.name} finished ${ordinal(report.team.place)}`
              : `${report.team.name} was not placed`}
          </h2>
          <p className="m-0 text-sm text-muted-foreground">
            {formatNumber(report.team.counted)} of {formatNumber(report.team.members)} members
            counted.
            {report.team.averageScore !== null
              ? ` Average score ${formatNumber(report.team.averageScore, { maximumFractionDigits: 2 })}.`
              : ""}
            {report.team.averageDiscipline !== null
              ? ` Average discipline ${formatNumber(report.team.averageDiscipline, { maximumFractionDigits: 2 })} / 100.`
              : ""}
          </p>
        </section>
      ) : null}

      {report.awards.length > 0 ? (
        <section className="flex flex-col gap-3">
          <h2 className="m-0 text-lg font-bold text-foreground">Your awards</h2>
          <ul className="m-0 flex list-none flex-wrap gap-3 p-0">
            {report.awards.map((award) => (
              <li
                key={`${award.key}-${String(award.place)}`}
                className="flex items-center gap-2.5 rounded-xl border border-border bg-card px-4 py-3 text-sm font-semibold text-foreground"
              >
                <Award className="h-5 w-5 text-warning-text" aria-hidden="true" />
                {awardTitle(award.key, award.place)}
              </li>
            ))}
          </ul>
          {report.awards.some((award) => award.certificatePending) ? (
            <p className={`m-0 ${noticeClass}`}>
              Your certificate is waiting for your name. Add your full name on{" "}
              <Link
                href="/profile"
                prefetch={false}
                className="font-semibold text-primary hover:underline"
              >
                your profile
              </Link>{" "}
              and the academy will issue it.
            </p>
          ) : null}
          {detail.status === "final" ? (
            <p className="m-0 text-sm text-muted-foreground">
              Certificates and badges are in{" "}
              <Link
                href="/certificates"
                prefetch={false}
                className="font-semibold text-primary hover:underline"
              >
                your certificates
              </Link>{" "}
              and{" "}
              <Link
                href="/achievements"
                prefetch={false}
                className="font-semibold text-primary hover:underline"
              >
                achievements
              </Link>
              .
            </p>
          ) : (
            <p className="m-0 text-sm text-muted-foreground">
              Certificates and badges are issued when the academy confirms the results.
            </p>
          )}
        </section>
      ) : null}

      <section className="flex flex-col gap-3">
        <h2 className="m-0 text-lg font-bold text-foreground">Your numbers</h2>
        <dl className="m-0 grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-border bg-border sm:grid-cols-3 lg:grid-cols-5">
          <Metric label="Final equity" value={virtualMoney(metrics.finalEquity)} />
          <Metric
            label="Return"
            value={signedPercent(metrics.returnPercent)}
            tone={profitTone(metrics.returnPercent)}
          />
          <Metric
            label="Profit"
            value={virtualMoney(metrics.profit, true)}
            tone={profitTone(metrics.profit)}
          />
          <Metric label="Deepest drawdown" value={plainPercent(metrics.maxDrawdownPercent, 2)} />
          <Metric label="Return over drawdown" value={number(metrics.returnOverDrawdown)} />
          <Metric label="Closed trades" value={formatNumber(metrics.closedTrades)} />
          <Metric
            label="Win rate"
            value={metrics.winRate === null ? "-" : plainPercent(metrics.winRate, 0)}
          />
          <Metric label="Trading days" value={formatNumber(metrics.tradingDays)} />
          <Metric
            label="Consistency"
            value={`${formatNumber(Math.round(metrics.consistencyScore))} / 100`}
            note={
              metrics.profit > 0 && metrics.tradingDays < 2
                ? "All your profit came from one day."
                : undefined
            }
          />
          <Metric label="Rule breaks" value={formatNumber(metrics.ruleBreaks)} />
        </dl>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="m-0 text-lg font-bold text-foreground">How you traded</h2>
        <p className="m-0 max-w-[65ch] text-sm text-muted-foreground">
          Patterns the academy looks for in every trader. They describe habits, not luck.
        </p>
        <ul className="m-0 grid list-none gap-3 p-0 md:grid-cols-2">
          {behaviour.findings.map((finding) => (
            <li
              key={finding.key}
              className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="m-0 text-base font-bold text-foreground">
                  {FINDING_LABELS[finding.key]}
                </h3>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${FINDING_LEVEL_TONE[finding.level]}`}
                >
                  {FINDING_LEVEL_LABELS[finding.level]}
                </span>
              </div>
              <p className="m-0 text-sm leading-relaxed text-foreground">{finding.summary}</p>
            </li>
          ))}
        </ul>
      </section>

      {report.mentorReview ? (
        <section className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5 sm:p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="m-0 text-lg font-bold text-foreground">Mentor feedback</h2>
            {report.mentorReview.score !== null ? (
              <p className="m-0 text-sm text-muted-foreground">
                Score{" "}
                <span className="text-base font-bold text-foreground tabular-nums">
                  {formatNumber(report.mentorReview.score)}
                </span>{" "}
                / 100
              </p>
            ) : null}
          </div>
          {report.mentorReview.feedback ? (
            <p className="m-0 whitespace-pre-line text-sm leading-relaxed text-foreground">
              {report.mentorReview.feedback}
            </p>
          ) : null}
        </section>
      ) : null}

      <section className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5 sm:p-6">
        <h2 className="m-0 text-lg font-bold text-foreground">Your reflection</h2>
        <ReflectionForm
          competitionId={detail.id}
          initial={report.reflection}
          required={detail.learning.reflectionRequired}
          open={detail.status === "review"}
        />
      </section>
    </div>
  );
}
