"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ExternalLink } from "lucide-react";
import type { StaffResult } from "@atlas/contracts/results-wall/results-wall.schemas";
import {
  fieldClassName,
  ghostButtonClassName,
  primaryButtonClassName,
} from "../analytics/analytics-admin-shared";
import {
  AdminDomainPageShell,
  adminDomainCardClassName,
} from "../admin/domain/admin-domain-shared";
import { clientApi } from "../../lib/client-api";
import { formatDateTime } from "../../lib/format/academy-format";
import { NAME_DISPLAYS, kindLabel } from "./results-wall-model";

type Tab = "PENDING" | "APPROVED" | "DECLINED";

const TABS: ReadonlyArray<{ value: Tab; label: string }> = [
  { value: "PENDING", label: "Waiting" },
  { value: "APPROVED", label: "On the wall" },
  { value: "DECLINED", label: "Declined" },
];

function nameModeLabel(mode: StaffResult["nameDisplay"]): string {
  return NAME_DISPLAYS.find((entry) => entry.value === mode)?.label ?? mode;
}

/**
 * The results wall review queue (competitor plan #17): open the private proof,
 * then approve (it goes on the public wall) or decline, with a note the learner
 * gets. An approved result can be taken down again.
 */
export function ResultsWallReviewPanel() {
  const [tab, setTab] = useState<Tab>("PENDING");
  const [items, setItems] = useState<StaffResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await clientApi.get<{ data: { items: StaffResult[] } }>(
        `/api/v1/results-wall?status=${tab}`,
      );
      setItems(response.data.items);
    } catch (caught) {
      setError(caught);
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [tab]);

  useEffect(() => {
    void load();
  }, [load]);

  async function openProof(item: StaffResult) {
    // Opened before the request so the browser doesn't block it as a pop-up.
    const win = window.open("", "_blank", "noopener");
    try {
      const response = await clientApi.get<{ data: { url: string } }>(
        `/api/v1/results-wall/${encodeURIComponent(item.id)}/proof`,
      );
      if (win) win.location.href = response.data.url;
      else window.location.assign(response.data.url);
    } catch (caught) {
      win?.close();
      setError(caught);
    }
  }

  async function decide(item: StaffResult, decision: "approve" | "decline" | "unpublish") {
    setBusyId(item.id);
    setError(null);
    try {
      const note = notes[item.id]?.trim();
      await clientApi.post(
        `/api/v1/results-wall/${encodeURIComponent(item.id)}/decision`,
        { decision, ...(note ? { note } : {}) },
        `result-decision-${item.id}`,
        {
          successMessage:
            decision === "approve"
              ? "On the results wall. The learner is told."
              : decision === "decline"
                ? "Declined. The learner is told."
                : "Taken off the wall. The learner is told.",
        },
      );
      setItems((current) => current.filter((entry) => entry.id !== item.id));
    } catch (caught) {
      setError(caught);
    } finally {
      setBusyId("");
    }
  }

  return (
    <AdminDomainPageShell
      title="Results wall"
      description="Learners share results with a proof screenshot. Check the proof, then approve it for the public results page or decline it. The proof is never public."
      error={error}
    >
      <div className={adminDomainCardClassName}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex gap-2" role="tablist" aria-label="Which results">
            {TABS.map((entry) => (
              <button
                key={entry.value}
                type="button"
                role="tab"
                aria-selected={tab === entry.value}
                className={
                  tab === entry.value
                    ? "rounded-full bg-[var(--admin-primary)] px-3 py-1 text-sm font-semibold text-[var(--admin-on-primary)]"
                    : "rounded-full bg-[var(--admin-surface-low)] px-3 py-1 text-sm text-[var(--admin-on-surface-variant)] hover:bg-[var(--admin-surface-high)]"
                }
                onClick={() => {
                  setTab(entry.value);
                }}
              >
                {entry.label}
              </button>
            ))}
          </div>
          <Link
            href="/results"
            target="_blank"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--admin-primary)] hover:underline"
          >
            See the public page
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>

        {loading ? (
          <p className="mt-4 text-sm text-[var(--admin-on-surface-variant)]">Loading…</p>
        ) : items.length === 0 ? (
          <p className="mt-4 text-sm text-[var(--admin-on-surface-variant)]">
            {tab === "PENDING"
              ? "Nothing waiting. Learners share results from My results in their account."
              : "None yet."}
          </p>
        ) : (
          <ul className="mt-4 divide-y divide-[var(--admin-border)]">
            {items.map((item) => (
              <li key={item.id} className="flex flex-col gap-4 py-4 lg:flex-row lg:items-start">
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-[var(--admin-primary)]">
                    {kindLabel(item.kind)}
                  </p>
                  <p className="mt-0.5 font-semibold text-[var(--admin-on-surface)]">
                    {item.headline}
                  </p>
                  {item.story ? (
                    <p className="mt-1 max-w-[65ch] text-sm text-[var(--admin-on-surface)]">
                      {item.story}
                    </p>
                  ) : null}
                  <p className="mt-2 text-sm text-[var(--admin-on-surface-variant)]">
                    {[
                      item.learnerEmail
                        ? `${item.learnerName} (${item.learnerEmail})`
                        : item.learnerName,
                      `shown as ${item.shownAs} (${nameModeLabel(item.nameDisplay).toLowerCase()})`,
                      item.achievedOn ? `on ${item.achievedOn}` : null,
                      `shared ${formatDateTime(new Date(item.createdAt))}`,
                    ]
                      .filter(Boolean)
                      .join(", ")}
                  </p>
                  {item.reviewNote && tab !== "PENDING" ? (
                    <p className="mt-1 text-sm text-[var(--admin-on-surface-variant)]">
                      Note: {item.reviewNote}
                    </p>
                  ) : null}
                </div>
                <div className="flex w-full flex-col gap-2 lg:w-80">
                  {item.hasProof ? (
                    <button
                      type="button"
                      className={ghostButtonClassName}
                      onClick={() => void openProof(item)}
                    >
                      Open proof
                    </button>
                  ) : (
                    <p className="text-sm text-[var(--admin-on-surface-variant)]">
                      No proof attached.
                    </p>
                  )}
                  {tab !== "DECLINED" ? (
                    <label className="block text-sm">
                      <span className="sr-only">Note to {item.learnerName}</span>
                      <input
                        className={fieldClassName}
                        maxLength={1000}
                        placeholder="Note to the learner (optional)"
                        value={notes[item.id] ?? ""}
                        onChange={(e) => {
                          const value = e.target.value;
                          setNotes((current) => ({ ...current, [item.id]: value }));
                        }}
                      />
                    </label>
                  ) : null}
                  {tab === "PENDING" ? (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        className={primaryButtonClassName}
                        disabled={busyId !== ""}
                        onClick={() => void decide(item, "approve")}
                      >
                        {busyId === item.id ? "Saving…" : "Approve"}
                      </button>
                      <button
                        type="button"
                        className={ghostButtonClassName}
                        disabled={busyId !== ""}
                        onClick={() => void decide(item, "decline")}
                      >
                        Decline
                      </button>
                    </div>
                  ) : tab === "APPROVED" ? (
                    <button
                      type="button"
                      className={ghostButtonClassName}
                      disabled={busyId !== ""}
                      onClick={() => void decide(item, "unpublish")}
                    >
                      Take it down
                    </button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </AdminDomainPageShell>
  );
}
