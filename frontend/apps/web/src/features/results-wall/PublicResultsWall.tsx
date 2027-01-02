import Link from "next/link";
import { BadgeCheck } from "lucide-react";
import type { PublicResultsResponse } from "@atlas/contracts/results-wall/results-wall.schemas";
import { RESULT_KINDS, RESULTS_DISCLAIMER } from "./results-wall-model";

type Props = { data: PublicResultsResponse["data"]; kind: string | null };

function dayLabel(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(iso));
}

const chipBase =
  "rounded-full border-[1.5px] px-4 py-1.5 text-[14px] font-semibold no-underline transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fba-ind)]";

/**
 * The academy's public results wall (competitor plan #17): results learners
 * shared and staff checked, under the name each learner chose. The proof
 * itself is never shown here.
 */
export function PublicResultsWall({ data, kind }: Props) {
  const total = Object.values(data.counts).reduce((sum, n) => sum + n, 0);
  const kinds = RESULT_KINDS.filter((entry) => (data.counts[entry.value] ?? 0) > 0);

  return (
    <div className="px-7 pb-24 pt-16 max-[768px]:px-4 max-[768px]:pt-10">
      <div className="mx-auto max-w-[1100px]">
        <header className="max-w-[640px]">
          <h1 className="m-0 text-[40px] font-extrabold leading-[1.1] text-[var(--fba-tx)] max-[768px]:text-[30px]">
            Learner results
          </h1>
          <p className="m-0 mt-3 text-base leading-[1.7] text-[var(--fba-tx2)]">
            Milestones our learners shared with us. We check each one before it goes up.
          </p>
        </header>

        {kinds.length > 1 ? (
          <nav aria-label="Filter results" className="mt-8 flex flex-wrap gap-2">
            <Link
              href="/results"
              aria-current={kind ? undefined : "page"}
              className={`${chipBase} ${kind ? "border-[var(--fba-bdr)] text-[var(--fba-tx2)] hover:border-[var(--fba-ind)]" : "border-[var(--fba-ind)] bg-[var(--fba-ind-l)] text-[var(--fba-ind-tx)]"}`}
            >
              All ({total})
            </Link>
            {kinds.map((entry) => (
              <Link
                key={entry.value}
                href={`/results?kind=${entry.value}`}
                aria-current={kind === entry.value ? "page" : undefined}
                className={`${chipBase} ${kind === entry.value ? "border-[var(--fba-ind)] bg-[var(--fba-ind-l)] text-[var(--fba-ind-tx)]" : "border-[var(--fba-bdr)] text-[var(--fba-tx2)] hover:border-[var(--fba-ind)]"}`}
              >
                {entry.label} ({data.counts[entry.value] ?? 0})
              </Link>
            ))}
          </nav>
        ) : null}

        {data.items.length === 0 ? (
          <p className="m-0 mt-10 text-[15px] text-[var(--fba-tx2)]">
            No results here yet. Learners share theirs from their account.
          </p>
        ) : (
          <ul className="m-0 mt-8 grid list-none grid-cols-3 gap-5 p-0 max-[960px]:grid-cols-2 max-[640px]:grid-cols-1">
            {data.items.map((item) => (
              <li
                key={item.id}
                className="flex flex-col rounded-2xl border-[1.5px] border-[var(--fba-bdr)] bg-[var(--fba-surf)] p-6"
              >
                <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-[var(--fba-ind-l)] px-3 py-1 text-[12px] font-semibold text-[var(--fba-ind-tx)]">
                  <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  {item.kindLabel}
                </span>
                <h2 className="m-0 mt-4 text-[19px] font-extrabold leading-snug text-[var(--fba-tx)]">
                  {item.headline}
                </h2>
                {item.story ? (
                  <p className="m-0 mt-2 line-clamp-5 text-[14px] leading-[1.65] text-[var(--fba-tx2)]">
                    {item.story}
                  </p>
                ) : null}
                <p className="m-0 mt-auto pt-5 text-[13px] text-[var(--fba-tx3)]">
                  {item.shownAs}, {dayLabel(item.achievedOn ?? item.approvedAt)}
                </p>
              </li>
            ))}
          </ul>
        )}

        <p className="m-0 mt-12 max-w-[720px] text-[13px] leading-[1.6] text-[var(--fba-tx3)]">
          {RESULTS_DISCLAIMER}
        </p>
      </div>
    </div>
  );
}
