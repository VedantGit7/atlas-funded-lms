import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageGate } from "../../../../../components/patterns/PageGate";
import { CompetitionTabs } from "../../../../../features/trading-competitions/learner/CompetitionTabs";
import { ReportView } from "../../../../../features/trading-competitions/learner/ReportView";
import { competitionPageError } from "../../../../../features/trading-competitions/learner/competition-page-error";
import { tradingCompetitionsServerApi } from "@/modules/trading-competitions/trading-competitions.server-api";
import { loadAcademyFormat } from "../../../../../lib/format/load-academy-format";

export const metadata: Metadata = { title: "My competition report" };

export default async function CompetitionReportPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  // Dates and money on this page use the academy's time zone and locale.
  await loadAcademyFormat();
  const { id } = await params;
  let detail;
  let report;
  try {
    detail = (await tradingCompetitionsServerApi.getMine(id)).data;
    if (
      detail.eligibility === "joined" &&
      detail.learning.personalReport &&
      (detail.status === "review" || detail.status === "final")
    ) {
      report = (await tradingCompetitionsServerApi.getMyReport(id)).data;
    }
  } catch (error) {
    return competitionPageError(error, "My report");
  }
  if (!report) redirect(`/competitions/${id}`);
  return (
    <PageGate state="ready" title="My report">
      <main className="flex flex-col gap-6">
        <CompetitionTabs
          competitionId={detail.id}
          title={detail.title}
          current="report"
          joined
          showReport
        />
        <ReportView detail={detail} report={report} />
      </main>
    </PageGate>
  );
}
