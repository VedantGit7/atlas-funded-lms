import type { Metadata } from "next";
import { AdminPageGate } from "../../../../../components/patterns/AdminPageGate";
import { CompetitionSettingsForm } from "../../../../../features/trading-competitions/admin/CompetitionSettingsForm";
import { AdminCompetitionHeader } from "../../../../../features/trading-competitions/admin/admin-header";
import { adminCompetitionPageError } from "../../../../../features/trading-competitions/admin/admin-page-error";
import { loadSettingsFormOptions } from "../../../../../features/trading-competitions/admin/settings-options";
import { tradingCompetitionsServerApi } from "../../../../../modules/trading-competitions/trading-competitions.server-api";
import { loadAcademyFormat } from "../../../../../lib/format/load-academy-format";

export const metadata: Metadata = { title: "Edit trading competition" };

const TITLE = "Edit competition";

export default async function EditTradingCompetitionPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  // Dates and money on this page use the academy's time zone and locale.
  await loadAcademyFormat();
  const { id } = await params;
  let competition;
  try {
    competition = (await tradingCompetitionsServerApi.getForAdmin(id)).data;
  } catch (error) {
    return adminCompetitionPageError(error, "T105", TITLE);
  }
  if (competition.status === "final" || competition.status === "cancelled") {
    return (
      <AdminPageGate
        screenId="T105"
        state="error"
        title={TITLE}
        errorMessage="This competition is over, so its settings can no longer change."
      />
    );
  }
  const options = await loadSettingsFormOptions();
  return (
    <AdminPageGate screenId="T105" state="ready" title={TITLE}>
      <div className="flex flex-col gap-6">
        <AdminCompetitionHeader
          title={`Edit ${competition.settings.title}`}
          back={{
            href: `/admin/trading-competitions/${competition.id}`,
            label: "Back to competition",
          }}
        />
        <CompetitionSettingsForm
          mode="edit"
          competitionId={competition.id}
          status={competition.status}
          participants={competition.counts.participants}
          initial={competition.settings}
          options={options}
        />
      </div>
    </AdminPageGate>
  );
}
