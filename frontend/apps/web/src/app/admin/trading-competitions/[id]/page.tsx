import type { Metadata } from "next";
import { AdminPageGate } from "../../../../components/patterns/AdminPageGate";
import { CompetitionAdminDetail } from "../../../../features/trading-competitions/admin/CompetitionAdminDetail";
import { adminCompetitionPageError } from "../../../../features/trading-competitions/admin/admin-page-error";
import { tradingCompetitionsServerApi } from "../../../../modules/trading-competitions/trading-competitions.server-api";
import { loadAcademyFormat } from "../../../../lib/format/load-academy-format";

export const metadata: Metadata = { title: "Trading competition" };

const TITLE = "Trading competition";

export default async function AdminTradingCompetitionPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  // Dates and money on this page use the academy's time zone and locale.
  await loadAcademyFormat();
  const { id } = await params;
  let competition;
  let participants;
  try {
    const [detail, list] = await Promise.all([
      tradingCompetitionsServerApi.getForAdmin(id),
      tradingCompetitionsServerApi.listParticipants(id),
    ]);
    competition = detail.data;
    participants = list.data.items;
  } catch (error) {
    return adminCompetitionPageError(error, "T104", TITLE);
  }
  return (
    <AdminPageGate screenId="T104" state="ready" title={competition.settings.title}>
      <CompetitionAdminDetail initial={competition} participants={participants} />
    </AdminPageGate>
  );
}
