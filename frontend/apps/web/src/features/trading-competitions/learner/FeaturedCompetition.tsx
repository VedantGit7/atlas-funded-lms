import Link from "next/link";
import { CalendarDays, Trophy, Users } from "lucide-react";
import { formatNumber } from "../../../lib/format/academy-format";
import { STATUS_LABELS, STATUS_TONE, dateRange, entryPrice, ordinal } from "../competition-format";
import type { LearnerCompetitionSummary } from "../competition-types";
import { callToAction, competitionHref } from "./CompetitionCard";
import { Countdown } from "./Countdown";

type Featured = { item: LearnerCompetitionSummary; reason: string };

const soonestFirst = (a: LearnerCompetitionSummary, b: LearnerCompetitionSummary) =>
  Date.parse(a.startsAt) - Date.parse(b.startsAt);

/**
 * The competition to put at the top of the page: the learner's own live one
 * first, then one they can join that is running, then the next to start.
 */
export function pickFeatured(items: LearnerCompetitionSummary[]): Featured | null {
  const live = items.filter((item) => item.status === "live");
  const upcoming = items.filter((item) => item.status === "scheduled").sort(soonestFirst);
  const joinable = (item: LearnerCompetitionSummary) =>
    item.eligibility === "can_join" ||
    item.eligibility === "needs_purchase" ||
    item.eligibility === "payment_pending";
  const mineLive = live.find((item) => item.eligibility === "joined");
  if (mineLive) return { item: mineLive, reason: "You're trading in this competition" };
  const openLive = live.find(joinable);
  if (openLive) return { item: openLive, reason: "Running now, and you can still join" };
  const mineNext = upcoming.find((item) => item.eligibility === "joined");
  if (mineNext) return { item: mineNext, reason: "Your next competition" };
  const next = upcoming.find(joinable) ?? upcoming[0];
  if (next) return { item: next, reason: "Coming up next" };
  return null;
}

export function FeaturedCompetition({ featured }: { featured: Featured }) {
  const { item, reason } = featured;
  const live = item.status === "live";
  return (
    <section
      aria-labelledby="featured-title"
      className="grid overflow-hidden rounded-3xl border border-border bg-card md:grid-cols-[minmax(0,1fr)_minmax(0,20rem)]"
    >
      <div className="flex flex-col gap-4 p-5 sm:p-7">
        <p className="m-0 text-xs font-semibold uppercase tracking-wide text-primary">{reason}</p>
        <div className="flex flex-col gap-2">
          <h2
            id="featured-title"
            className="m-0 text-2xl font-bold leading-tight tracking-tight text-foreground sm:text-3xl"
          >
            {item.title}
          </h2>
          {item.summary ? (
            <p className="m-0 max-w-[60ch] text-sm leading-relaxed text-muted-foreground">
              {item.summary}
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted-foreground">
          <span
            className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_TONE[item.status]}`}
          >
            {STATUS_LABELS[item.status]}
          </span>
          <span className="font-semibold">{entryPrice(item)}</span>
          <span className="inline-flex items-center gap-1.5">
            <Users className="h-4 w-4" aria-hidden="true" />
            {formatNumber(item.participants)} {item.participants === 1 ? "trader" : "traders"}
            {item.myEntry?.rank ? `, you're ${ordinal(item.myEntry.rank)}` : ""}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <CalendarDays className="h-4 w-4" aria-hidden="true" />
            {dateRange(item.startsAt, item.endsAt)}
          </span>
        </div>
        <Countdown to={live ? item.endsAt : item.startsAt} label={live ? "Ends in" : "Starts in"} />
        <div className="mt-1 flex flex-wrap items-center gap-3">
          <Link
            href={competitionHref(item)}
            prefetch={false}
            className="inline-flex h-11 items-center justify-center rounded-lg bg-primary px-5 text-sm font-bold text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            {callToAction(item)}
          </Link>
          <Link
            href={`/competitions/${item.id}`}
            prefetch={false}
            className="inline-flex h-11 items-center justify-center rounded-lg px-4 text-sm font-semibold text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Rules and awards
          </Link>
          <Link
            href={`/competitions/${item.id}/leaderboard`}
            prefetch={false}
            className="inline-flex h-11 items-center justify-center rounded-lg px-4 text-sm font-semibold text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Leaderboard
          </Link>
        </div>
      </div>
      {item.coverImageUrl ? (
        <img
          src={item.coverImageUrl}
          alt=""
          className="hidden h-full min-h-56 w-full object-cover md:block"
        />
      ) : (
        <div
          aria-hidden="true"
          className="hidden items-center justify-center bg-gradient-to-br from-warning/20 via-primary/10 to-transparent md:flex"
        >
          <Trophy className="h-24 w-24 text-warning-text/70" strokeWidth={1.25} />
        </div>
      )}
    </section>
  );
}
