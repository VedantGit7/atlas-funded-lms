import type { Metadata } from "next";
import { PageGate } from "../../../../../components/patterns/PageGate";
import { CompetitionTabs } from "../../../../../features/trading-competitions/learner/CompetitionTabs";
import { LeaderboardView } from "../../../../../features/trading-competitions/learner/LeaderboardView";
import { competitionPageError } from "../../../../../features/trading-competitions/learner/competition-page-error";
import { tradingCompetitionsServerApi } from "@/modules/trading-competitions/trading-competitions.server-api";
import { loadAcademyFormat } from "../../../../../lib/format/load-academy-format";

export const metadata: Metadata = { title: "Competition leaderboard" };

export default async function CompetitionLeaderboardPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  // Dates and money on this page use the academy's time zone and locale.
  await loadAcademyFormat();
  const { id } = await params;
  try {
    const [{ data: detail }, { data: board }] = await Promise.all([
      tradingCompetitionsServerApi.getMine(id),
      tradingCompetitionsServerApi.getLeaderboard(id),
    ]);
    return (
      <PageGate state="ready" title="Leaderboard">
        <main className="flex flex-col gap-6">
          <CompetitionTabs
            competitionId={detail.id}
            title={detail.title}
            current="leaderboard"
            joined={detail.eligibility === "joined"}
            showReport={
              detail.learning.personalReport &&
              (detail.status === "review" || detail.status === "final")
            }
          />
          <LeaderboardView competitionId={detail.id} initial={board} />
        </main>
      </PageGate>
    );
  } catch (error) {
    return competitionPageError(error, "Leaderboard");
  }
}
