import type { Metadata } from "next";
import Link from "next/link";
import { ChartCandlestick, Plus } from "lucide-react";
import { AdminPageGate } from "../../../components/patterns/AdminPageGate";
import { formatNumber } from "../../../lib/format/academy-format";
import { primaryButtonClassName } from "../../../features/gamification/gamification-admin-shared";
import { AdminCompetitionHeader } from "../../../features/trading-competitions/admin/admin-header";
import { adminCompetitionPageError } from "../../../features/trading-competitions/admin/admin-page-error";
import {
  ADMIN_STATUS_TONE,
  STATUS_LABELS,
  dateRange,
  entryPrice,
} from "../../../features/trading-competitions/competition-format";
import { tradingCompetitionsServerApi } from "../../../modules/trading-competitions/trading-competitions.server-api";
import { loadAcademyFormat } from "../../../lib/format/load-academy-format";

export const metadata: Metadata = { title: "Trading competitions" };

const TITLE = "Trading competitions";

export default async function AdminTradingCompetitionsPage() {
  // Dates and money on this page use the academy's time zone and locale.
  await loadAcademyFormat();
  let items;
  try {
    items = (await tradingCompetitionsServerApi.listForAdmin()).data.items;
  } catch (error) {
    return adminCompetitionPageError(error, "T102", TITLE);
  }
  const newButton = (
    <Link href="/admin/trading-competitions/new" className={primaryButtonClassName}>
      <Plus className="h-4 w-4" aria-hidden="true" />
      New competition
    </Link>
  );
  return (
    <AdminPageGate screenId="T102" state="ready" title={TITLE}>
      <div className="flex flex-col gap-6">
        <AdminCompetitionHeader
          title={TITLE}
          description="Practice competitions on a simulated gold market with virtual money. Winners get certificates and badges, never cash."
          actions={newButton}
        />
        {items.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-[var(--admin-border)] bg-[var(--admin-surface)] px-6 py-14 text-center">
            <ChartCandlestick
              className="h-8 w-8 text-[var(--admin-on-surface-variant)]"
              aria-hidden="true"
            />
            <h2 className="m-0 text-base font-semibold text-[var(--admin-on-surface)]">
              No competitions yet
            </h2>
            <p className="m-0 max-w-md text-sm text-[var(--admin-on-surface-variant)]">
              Start from a template, set the dates and rules, then publish it when it's ready.
            </p>
            {newButton}
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-[var(--admin-border)] bg-[var(--admin-surface)]">
            <table className="w-full min-w-[720px] text-sm">
              <thead>
                <tr className="border-b border-[var(--admin-border)] bg-[var(--admin-surface-low)] text-left text-xs font-semibold text-[var(--admin-on-surface-variant)]">
                  <th scope="col" className="px-5 py-3">
                    Competition
                  </th>
                  <th scope="col" className="px-3 py-3">
                    Status
                  </th>
                  <th scope="col" className="px-3 py-3">
                    Dates
                  </th>
                  <th scope="col" className="px-3 py-3">
                    Entry
                  </th>
                  <th scope="col" className="px-3 py-3 text-right">
                    Traders
                  </th>
                  <th scope="col" className="px-5 py-3 text-right">
                    Flagged
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr
                    key={item.id}
                    className="border-b border-[var(--admin-border)] last:border-b-0 hover:bg-[var(--admin-surface-high)]"
                  >
                    <td className="px-5 py-3.5">
                      <Link
                        href={`/admin/trading-competitions/${item.id}`}
                        className="font-semibold text-[var(--admin-on-surface)] hover:text-[var(--admin-primary)]"
                      >
                        {item.title}
                      </Link>
                    </td>
                    <td className="px-3 py-3.5">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${ADMIN_STATUS_TONE[item.status]}`}
                      >
                        {STATUS_LABELS[item.status]}
                      </span>
                    </td>
                    <td className="px-3 py-3.5 text-[var(--admin-on-surface-variant)]">
                      {dateRange(item.startsAt, item.endsAt)}
                    </td>
                    <td className="px-3 py-3.5 text-[var(--admin-on-surface)]">
                      {entryPrice(item)}
                    </td>
                    <td className="px-3 py-3.5 text-right tabular-nums text-[var(--admin-on-surface)]">
                      {formatNumber(item.counts.participants)}
                    </td>
                    <td className="px-5 py-3.5 text-right tabular-nums text-[var(--admin-on-surface)]">
                      {item.counts.flagged > 0 ? formatNumber(item.counts.flagged) : "-"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </AdminPageGate>
  );
}
