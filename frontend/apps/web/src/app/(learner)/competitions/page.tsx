import type { Metadata } from "next";
import Link from "next/link";
import { PageGate, PageHeader } from "../../../components/patterns/PageGate";
import { CompetitionCard } from "../../../features/trading-competitions/learner/CompetitionCard";
import {
  CompetitionListTabs,
  LIST_TABS,
  type ListTab,
} from "../../../features/trading-competitions/learner/CompetitionListTabs";
import {
  FeaturedCompetition,
  pickFeatured,
} from "../../../features/trading-competitions/learner/FeaturedCompetition";
import { RecordsPanel } from "../../../features/trading-competitions/learner/RecordsPanel";
import { competitionPageError } from "../../../features/trading-competitions/learner/competition-page-error";
import type { LearnerCompetitionSummary } from "../../../features/trading-competitions/competition-types";
import { tradingCompetitionsServerApi } from "@/modules/trading-competitions/trading-competitions.server-api";
import { loadAcademyFormat } from "../../../lib/format/load-academy-format";

export const metadata: Metadata = { title: "Trading competitions" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

function isPast(item: LearnerCompetitionSummary): boolean {
  return item.status === "review" || item.status === "final" || item.eligibility === "ended";
}

function group(items: LearnerCompetitionSummary[]) {
  const mine = (item: LearnerCompetitionSummary) =>
    item.eligibility === "joined" || item.eligibility === "payment_pending";
  const finished = items.filter(isPast).sort((a, b) => Date.parse(b.endsAt) - Date.parse(a.endsAt));
  const running = items.filter((item) => !isPast(item));
  // Running first, then the soonest to start.
  const byStart = (a: LearnerCompetitionSummary, b: LearnerCompetitionSummary) =>
    (a.status === "live" ? 0 : 1) - (b.status === "live" ? 0 : 1) ||
    Date.parse(a.startsAt) - Date.parse(b.startsAt);
  return {
    joined: running.filter(mine).sort(byStart),
    open: running.filter((item) => !mine(item)).sort(byStart),
    finished,
  };
}

const EMPTY: Record<Exclude<ListTab, "records">, string> = {
  joined: "You haven't joined a competition that is running or coming up.",
  open: "Nothing is open right now. New competitions appear here as soon as the academy schedules them.",
  finished: "No competitions have finished yet. Finished ones stay here with their podium.",
};

function tabFrom(value: string | string[] | undefined): ListTab | null {
  const raw = Array.isArray(value) ? value[0] : value;
  return LIST_TABS.some((tab) => tab.key === raw) ? (raw as ListTab) : null;
}

export default async function CompetitionsPage({ searchParams }: Props) {
  // Dates and money on this page use the academy's time zone and locale.
  await loadAcademyFormat();
  const query = await searchParams;
  try {
    const list = await tradingCompetitionsServerApi.listMine();
    const groups = group(list.data.items);
    const featured = pickFeatured(list.data.items);
    // With no tab chosen, open the learner's own list if they have one.
    const tab =
      tabFrom(query["tab"]) ??
      (groups.joined.length > 0 ? "joined" : groups.open.length > 0 ? "open" : "finished");
    const shown = tab === "records" ? [] : groups[tab];
    const records =
      tab === "records" ? (await tradingCompetitionsServerApi.getRecords()).data : null;
    return (
      <PageGate state="ready" title="Trading competitions">
        <main className="flex flex-col gap-6">
          <PageHeader
            title="Trading competitions"
            description="Trade a simulated gold market with virtual money and see how your discipline holds up. No real money is ever at risk."
          />
          {featured ? <FeaturedCompetition featured={featured} /> : null}
          <CompetitionListTabs
            current={tab}
            counts={{
              joined: groups.joined.length,
              open: groups.open.length,
              finished: groups.finished.length,
            }}
          />
          {records ? (
            <RecordsPanel data={records} />
          ) : tab === "records" ? null : shown.length === 0 ? (
            <div className="flex flex-col items-start gap-3 rounded-2xl border border-border bg-card p-6 text-sm text-muted-foreground">
              <p className="m-0">{EMPTY[tab]}</p>
              {tab === "joined" && groups.open.length > 0 ? (
                <Link
                  href="/competitions?tab=open"
                  prefetch={false}
                  className="font-semibold text-primary hover:underline"
                >
                  See the open competitions
                </Link>
              ) : null}
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {shown.map((item) => (
                <CompetitionCard key={item.id} item={item} />
              ))}
            </div>
          )}
        </main>
      </PageGate>
    );
  } catch (error) {
    return competitionPageError(error, "Trading competitions");
  }
}
