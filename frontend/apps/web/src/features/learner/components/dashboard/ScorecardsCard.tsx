import { ClipboardCheck } from "lucide-react";
import type { MyScorecard } from "@atlas/contracts/batch-scorecards/batch-scorecards.schemas";

/**
 * The learner's class scorecards (competitor plan #20): their mark out of 10
 * on each criterion, with the coach's note, and whether they passed.
 */
export function ScorecardsCard({ items }: { items: MyScorecard[] }) {
  if (items.length === 0) return null;
  return (
    <section
      aria-labelledby="scorecards-heading"
      className="rounded-2xl border border-border bg-card p-5 shadow-sm"
    >
      <div className="flex items-center gap-2">
        <ClipboardCheck className="size-4 text-primary" aria-hidden />
        <h2 id="scorecards-heading" className="text-base font-bold text-foreground">
          Your scorecard
        </h2>
      </div>
      <div className="mt-4 space-y-5">
        {items.map((card) => {
          const marked = card.criteria.filter((criterion) => criterion.score !== null).length;
          return (
            <div key={card.batchId}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-sm font-semibold text-foreground">{card.batchName}</p>
                <p className="text-sm tabular-nums text-muted-foreground">
                  {card.passed ? (
                    <span className="font-semibold text-primary">Passed</span>
                  ) : card.average === null ? (
                    `${marked} of ${card.criteria.length} marked`
                  ) : (
                    `Average ${card.average} / 10, pass mark ${card.passMark}`
                  )}
                </p>
              </div>
              <ul className="mt-2 space-y-2">
                {card.criteria.map((criterion) => (
                  <li key={criterion.key}>
                    <div className="flex items-center justify-between gap-3 text-sm">
                      <span className="text-foreground">{criterion.label}</span>
                      <span className="tabular-nums text-muted-foreground">
                        {criterion.score === null ? "Not marked yet" : `${criterion.score} / 10`}
                      </span>
                    </div>
                    <div
                      className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted"
                      role="presentation"
                    >
                      <div
                        className="h-full rounded-full bg-primary"
                        style={{ width: `${((criterion.score ?? 0) / 10) * 100}%` }}
                      />
                    </div>
                    {criterion.note ? (
                      <p className="mt-1 text-xs text-muted-foreground">{criterion.note}</p>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </section>
  );
}
