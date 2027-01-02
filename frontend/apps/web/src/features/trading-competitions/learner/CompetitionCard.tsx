import Link from "next/link";
import { CalendarDays, Users } from "lucide-react";
import { formatNumber } from "../../../lib/format/academy-format";
import {
  ELIGIBILITY_MESSAGES,
  STATUS_LABELS,
  STATUS_TONE,
  dateRange,
  entryPrice,
  ordinal,
} from "../competition-format";
import type { LearnerCompetitionSummary } from "../competition-types";
import { PodiumLine } from "./Podium";

export function callToAction(item: LearnerCompetitionSummary): string {
  if (item.eligibility === "joined") {
    if (item.status === "live") return "Open trading room";
    if (item.status === "review" || item.status === "final") return "See your results";
    return "View your entry";
  }
  if (item.eligibility === "can_join") return "Join";
  if (item.eligibility === "needs_purchase") return "Enter";
  return "View details";
}

/** Where a competition's main button goes: straight to trading once joined and live. */
export function competitionHref(item: LearnerCompetitionSummary): string {
  return item.eligibility === "joined" && item.status === "live"
    ? `/competitions/${item.id}/trade`
    : `/competitions/${item.id}`;
}

export function CompetitionCard({ item }: { item: LearnerCompetitionSummary }) {
  const href = competitionHref(item);
  return (
    <article className="flex flex-col overflow-hidden rounded-2xl border border-border bg-card">
      {item.coverImageUrl ? (
        <img src={item.coverImageUrl} alt="" className="h-32 w-full object-cover" />
      ) : null}
      <div className="flex flex-1 flex-col gap-3 p-5">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_TONE[item.status]}`}
          >
            {STATUS_LABELS[item.status]}
          </span>
          <span className="text-xs font-semibold text-muted-foreground">{entryPrice(item)}</span>
        </div>
        <h3 className="m-0 text-lg font-bold leading-snug text-foreground">{item.title}</h3>
        {item.summary ? (
          <p className="m-0 line-clamp-2 text-sm text-muted-foreground">{item.summary}</p>
        ) : null}
        <dl className="m-0 mt-auto grid gap-1.5 text-sm text-muted-foreground">
          <div className="flex items-center gap-2">
            <CalendarDays className="h-4 w-4 shrink-0" aria-hidden="true" />
            <dt className="sr-only">Dates</dt>
            <dd className="m-0">{dateRange(item.startsAt, item.endsAt)}</dd>
          </div>
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 shrink-0" aria-hidden="true" />
            <dt className="sr-only">Traders</dt>
            <dd className="m-0">
              {formatNumber(item.participants)} {item.participants === 1 ? "trader" : "traders"}
              {item.myEntry?.rank ? `, you're ${ordinal(item.myEntry.rank)}` : ""}
            </dd>
          </div>
        </dl>
        {item.podium.length > 0 ? <PodiumLine places={item.podium} /> : null}
        {item.status === "review" ? (
          <p className="m-0 text-xs text-muted-foreground">
            The academy is checking the results. The podium appears once they are confirmed.
          </p>
        ) : null}
        {item.eligibility !== "joined" &&
        item.eligibility !== "can_join" &&
        item.eligibility !== "ended" ? (
          <p className="m-0 text-xs text-muted-foreground">
            {ELIGIBILITY_MESSAGES[item.eligibility]}
          </p>
        ) : null}
        <Link
          href={href}
          prefetch={false}
          className="mt-1 inline-flex h-11 items-center justify-center rounded-lg bg-primary px-5 text-sm font-bold text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          {callToAction(item)}
        </Link>
      </div>
    </article>
  );
}
