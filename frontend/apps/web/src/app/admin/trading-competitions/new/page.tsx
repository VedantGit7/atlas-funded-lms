import type { Metadata } from "next";
import { AdminPageGate } from "../../../../components/patterns/AdminPageGate";
import { CompetitionSettingsForm } from "../../../../features/trading-competitions/admin/CompetitionSettingsForm";
import { AdminCompetitionHeader } from "../../../../features/trading-competitions/admin/admin-header";
import { adminCompetitionPageError } from "../../../../features/trading-competitions/admin/admin-page-error";
import { loadSettingsFormOptions } from "../../../../features/trading-competitions/admin/settings-options";
import { tradingCompetitionsServerApi } from "../../../../modules/trading-competitions/trading-competitions.server-api";
import { loadAcademyFormat } from "../../../../lib/format/load-academy-format";

export const metadata: Metadata = { title: "New trading competition" };

const TITLE = "New trading competition";

export default async function NewTradingCompetitionPage() {
  // Dates and money on this page use the academy's time zone and locale.
  await loadAcademyFormat();
  try {
    // Confirms access (permission and plan) before showing the form.
    await tradingCompetitionsServerApi.listForAdmin();
  } catch (error) {
    return adminCompetitionPageError(error, "T103", TITLE);
  }
  const options = await loadSettingsFormOptions();
  return (
    <AdminPageGate screenId="T103" state="ready" title={TITLE}>
      <div className="flex flex-col gap-6">
        <AdminCompetitionHeader
          title={TITLE}
          back={{ href: "/admin/trading-competitions", label: "Trading competitions" }}
        />
        <CompetitionSettingsForm mode="create" options={options} />
      </div>
    </AdminPageGate>
  );
}
