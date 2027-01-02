"use client";

import { useCallback, useEffect, useState } from "react";
import {
  fieldClassName,
  ghostButtonClassName,
  primaryButtonClassName,
} from "../../analytics/analytics-admin-shared";
import { formatDateTime } from "../../../lib/format/academy-format";
import {
  decideBatchSeatRequest,
  fetchBatchSeatRequests,
  type Batch,
  type SeatRequest,
} from "./admin-domain-api";
import { adminDomainCardClassName } from "./admin-domain-shared";

const SOURCE_LABEL: Record<SeatRequest["source"], string> = {
  learner: "Course page",
  application: "Application form",
  staff: "Staff",
};

const STATUS_LABEL: Record<SeatRequest["status"], string> = {
  PENDING: "Waiting",
  APPROVED: "Approved",
  DECLINED: "Declined",
  WITHDRAWN: "Withdrawn",
};

function errorText(caught: unknown): string {
  return caught instanceof Error ? caught.message : "Something went wrong. Try again.";
}

/**
 * A batch's seat requests (competitor plan #18, #19): the waitlist in the order
 * people asked, with Approve (the learner joins the batch and its course) and
 * Decline. The learner is told either way, with the note when there is one.
 */
export function BatchSeatRequestsPanel({
  batch,
  onChanged,
  onClose,
}: {
  batch: Batch;
  onChanged: () => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<"PENDING" | "DECIDED">("PENDING");
  const [items, setItems] = useState<SeatRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetchBatchSeatRequests(batch.id, tab);
      setItems(response.data.items);
    } catch (caught) {
      setError(errorText(caught));
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [batch.id, tab]);

  useEffect(() => {
    void load();
  }, [load]);

  const seatsLeft =
    batch.seatLimit == null ? null : Math.max(batch.seatLimit - batch.memberCount, 0);
  const full = seatsLeft === 0;

  async function decide(request: SeatRequest, decision: "approve" | "decline") {
    setBusyId(request.id);
    setError("");
    try {
      const note = notes[request.id]?.trim();
      await decideBatchSeatRequest(request.id, { decision, ...(note ? { note } : {}) });
      setNotes((current) =>
        Object.fromEntries(Object.entries(current).filter(([id]) => id !== request.id)),
      );
      await load();
      onChanged();
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusyId("");
    }
  }

  return (
    <section className={adminDomainCardClassName} aria-labelledby="seat-requests-heading">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2
            id="seat-requests-heading"
            className="text-lg font-semibold text-[var(--admin-on-surface)]"
          >
            Seat requests for {batch.name}
          </h2>
          <p className="mt-1 text-sm text-[var(--admin-on-surface-variant)]">
            {seatsLeft == null
              ? `${batch.memberCount} learners, no seat limit.`
              : full
                ? `${batch.seatLimit === 1 ? "The only seat is" : `All ${String(batch.seatLimit)} seats are`} taken. Raise the seat limit to approve more.`
                : `${seatsLeft === 1 ? "1 seat" : `${seatsLeft} seats`} left of ${String(batch.seatLimit)}.`}
          </p>
        </div>
        <button type="button" className={ghostButtonClassName} onClick={onClose}>
          Close
        </button>
      </div>

      <div className="mt-4 flex gap-2" role="tablist" aria-label="Which requests">
        {(["PENDING", "DECIDED"] as const).map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            className={
              tab === value
                ? "rounded-full bg-[var(--admin-primary)] px-3 py-1 text-sm font-semibold text-[var(--admin-on-primary)]"
                : "rounded-full bg-[var(--admin-surface-low)] px-3 py-1 text-sm text-[var(--admin-on-surface-variant)] hover:bg-[var(--admin-surface-high)]"
            }
            onClick={() => {
              setTab(value);
            }}
          >
            {value === "PENDING" ? "Waiting" : "Decided"}
          </button>
        ))}
      </div>

      {error ? (
        <p role="alert" className="mt-3 text-sm text-[var(--admin-danger)]">
          {error}
        </p>
      ) : null}

      {loading ? (
        <p className="mt-4 text-sm text-[var(--admin-on-surface-variant)]">Loading…</p>
      ) : items.length === 0 ? (
        <p className="mt-4 text-sm text-[var(--admin-on-surface-variant)]">
          {tab === "PENDING"
            ? "No one is waiting. Learners ask for a seat from the course page, or through an application form linked to this batch."
            : "No decisions yet."}
        </p>
      ) : (
        <ol className="mt-4 divide-y divide-[var(--admin-border)]">
          {items.map((request, index) => (
            <li key={request.id} className="flex flex-col gap-3 py-4 lg:flex-row lg:items-start">
              <div className="min-w-0 flex-1">
                <p className="font-medium text-[var(--admin-on-surface)]">
                  {tab === "PENDING" ? (
                    <span className="mr-2 tabular-nums text-[var(--admin-on-surface-variant)]">
                      {index + 1}.
                    </span>
                  ) : null}
                  {request.name ?? request.email ?? "Learner"}
                </p>
                <p className="mt-0.5 text-sm text-[var(--admin-on-surface-variant)]">
                  {[
                    request.name && request.email ? request.email : null,
                    SOURCE_LABEL[request.source],
                    `asked ${formatDateTime(new Date(request.createdAt))}`,
                    request.membershipId ? null : "no account yet",
                  ]
                    .filter(Boolean)
                    .join(", ")}
                </p>
                {request.message ? (
                  <p className="mt-2 max-w-[65ch] text-sm text-[var(--admin-on-surface)]">
                    {request.message}
                  </p>
                ) : null}
                {tab === "DECIDED" ? (
                  <p className="mt-2 text-sm text-[var(--admin-on-surface-variant)]">
                    {STATUS_LABEL[request.status]}
                    {request.decidedAt ? ` on ${formatDateTime(new Date(request.decidedAt))}` : ""}
                    {request.decisionNote ? `. Note: ${request.decisionNote}` : ""}
                  </p>
                ) : null}
              </div>
              {tab === "PENDING" ? (
                <div className="flex w-full flex-col gap-2 lg:w-80">
                  <label className="block text-sm">
                    <span className="sr-only">Note to {request.name ?? "the learner"}</span>
                    <input
                      className={fieldClassName}
                      maxLength={1000}
                      placeholder="Note to the learner (optional)"
                      value={notes[request.id] ?? ""}
                      onChange={(e) => {
                        const value = e.target.value;
                        setNotes((current) => ({ ...current, [request.id]: value }));
                      }}
                    />
                  </label>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      className={primaryButtonClassName}
                      disabled={busyId !== "" || full}
                      title={full ? "All seats are taken" : undefined}
                      onClick={() => void decide(request, "approve")}
                    >
                      {busyId === request.id ? "Saving…" : "Approve"}
                    </button>
                    <button
                      type="button"
                      className={ghostButtonClassName}
                      disabled={busyId !== ""}
                      onClick={() => void decide(request, "decline")}
                    >
                      Decline
                    </button>
                  </div>
                </div>
              ) : null}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
