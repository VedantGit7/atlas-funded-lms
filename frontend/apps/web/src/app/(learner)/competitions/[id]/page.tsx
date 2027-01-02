import type { Metadata } from "next";
import { PageGate } from "../../../../components/patterns/PageGate";
import { CompetitionOverview } from "../../../../features/trading-competitions/learner/CompetitionOverview";
import { CompetitionTabs } from "../../../../features/trading-competitions/learner/CompetitionTabs";
import { JoinPanel } from "../../../../features/trading-competitions/learner/JoinPanel";
import { competitionPageError } from "../../../../features/trading-competitions/learner/competition-page-error";
import { tradingCompetitionsServerApi } from "@/modules/trading-competitions/trading-competitions.server-api";
import { loadAcademyFormat } from "../../../../lib/format/load-academy-format";

export const metadata: Metadata = { title: "Trading competition" };

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function CompetitionPage({ params, searchParams }: Props) {
  // Dates and money on this page use the academy's time zone and locale.
  await loadAcademyFormat();
  const { id } = await params;
  const query = await searchParams;
  const checkoutParam = Array.isArray(query["checkout"]) ? query["checkout"][0] : query["checkout"];
  const checkout =
    checkoutParam === "success" || checkoutParam === "cancelled" ? checkoutParam : null;
  try {
    const { data: detail } = await tradingCompetitionsServerApi.getMine(id);
    const joined = detail.eligibility === "joined";
    return (
      <PageGate state="ready" title={detail.title}>
        <main className="flex flex-col gap-6">
          <CompetitionTabs
            competitionId={detail.id}
            title={detail.title}
            current="overview"
            joined={joined}
            showReport={
              detail.learning.personalReport &&
              (detail.status === "review" || detail.status === "final")
            }
          />
          <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
            <CompetitionOverview detail={detail} />
            <div className="order-first lg:order-none">
              <JoinPanel detail={detail} checkout={checkout} />
            </div>
          </div>
        </main>
      </PageGate>
    );
  } catch (error) {
    return competitionPageError(error, "Trading competition");
  }
}
