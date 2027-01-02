import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageGate } from "../../../../../components/patterns/PageGate";
import { CompetitionTabs } from "../../../../../features/trading-competitions/learner/CompetitionTabs";
import { TradingRoom } from "../../../../../features/trading-competitions/learner/TradingRoom";
import { competitionPageError } from "../../../../../features/trading-competitions/learner/competition-page-error";
import { tradingCompetitionsServerApi } from "@/modules/trading-competitions/trading-competitions.server-api";
import { loadAcademyFormat } from "../../../../../lib/format/load-academy-format";

export const metadata: Metadata = { title: "Trading room" };

export default async function TradingRoomPage({ params }: { params: Promise<{ id: string }> }) {
  // Dates and money on this page use the academy's time zone and locale.
  await loadAcademyFormat();
  const { id } = await params;
  let detail;
  let account;
  try {
    detail = (await tradingCompetitionsServerApi.getMine(id)).data;
    if (detail.eligibility === "joined") {
      account = (await tradingCompetitionsServerApi.getMyAccount(id)).data;
    }
  } catch (error) {
    return competitionPageError(error, "Trading room");
  }
  // Only entrants have an account: everyone else joins from the overview.
  if (!account) redirect(`/competitions/${id}`);
  return (
    <PageGate state="ready" title="Trading room">
      <main className="flex flex-col gap-6">
        <CompetitionTabs
          competitionId={detail.id}
          title={detail.title}
          current="trade"
          joined
          showReport={
            detail.learning.personalReport &&
            (detail.status === "review" || detail.status === "final")
          }
        />
        <TradingRoom competitionId={detail.id} initialAccount={account} />
      </main>
    </PageGate>
  );
}
