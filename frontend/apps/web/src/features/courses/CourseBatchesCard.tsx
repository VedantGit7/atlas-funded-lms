"use client";

import { useState } from "react";
import { UsersRound } from "lucide-react";
import type { CourseBatch } from "@atlas/contracts/batch-seats/batch-seats.schemas";
import { ClientApiError, clientApi } from "../../lib/client-api";
import { formatDate } from "../../lib/format/academy-format";

function formatDay(iso: string): string {
  // Batch dates are whole days stored at UTC midnight; the academy's locale
  // keeps the server and browser renders the same.
  return formatDate(iso, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

function datesOf(batch: CourseBatch): string | null {
  if (batch.startsAt && batch.endsAt) {
    return `${formatDay(batch.startsAt)} to ${formatDay(batch.endsAt)}`;
  }
  if (batch.startsAt) return `Starts ${formatDay(batch.startsAt)}`;
  if (batch.endsAt) return `Until ${formatDay(batch.endsAt)}`;
  return null;
}

function seatsText(batch: CourseBatch): string {
  if (batch.seatsLeft == null) return "Open seats";
  if (batch.seatsLeft === 0) return "Full, waitlist open";
  return batch.seatsLeft === 1 ? "1 seat left" : `${batch.seatsLeft} seats left`;
}

function standingText(batch: CourseBatch): string | null {
  const mine = batch.mine;
  if (!mine) return null;
  if (mine.status === "MEMBER") return "You have a seat in this batch.";
  if (mine.status === "PENDING") {
    const full = batch.seatsLeft === 0;
    return full
      ? `You're number ${mine.queuePosition ?? 1} on the waitlist. We'll tell you when there's a decision.`
      : "You've asked for a seat. We'll tell you when there's a decision.";
  }
  return "Your last request wasn't accepted. You can ask again.";
}

/**
 * The course's batches, with seats left (competitor plan #18): the learner asks
 * for a seat, or joins the waitlist when the batch is full, and staff decide.
 */
export function CourseBatchesCard({
  courseId,
  initialBatches,
}: {
  courseId: string;
  initialBatches: CourseBatch[];
}) {
  const [batches, setBatches] = useState(initialBatches);
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState<string | null>(null);

  function patch(batchId: string, mine: CourseBatch["mine"]) {
    setBatches((current) =>
      current.map((batch) => (batch.id === batchId ? { ...batch, mine } : batch)),
    );
  }

  async function ask(batch: CourseBatch) {
    setBusyId(batch.id);
    setError(null);
    try {
      await clientApi.post(
        `/api/v1/batches/${encodeURIComponent(batch.id)}/seat-request`,
        {},
        `seat-request-${batch.id}`,
        {
          successMessage: batch.seatsLeft === 0 ? "You're on the waitlist" : "Request sent",
        },
      );
      const refreshed = await clientApi.get<{ data: { items: CourseBatch[] } }>(
        `/api/v1/courses/${encodeURIComponent(courseId)}/batches`,
      );
      setBatches(refreshed.data.items);
    } catch (caught) {
      setError(caught instanceof ClientApiError ? caught.message : "That didn't work. Try again.");
    } finally {
      setBusyId("");
    }
  }

  async function withdraw(batch: CourseBatch) {
    setBusyId(batch.id);
    setError(null);
    try {
      await clientApi.delete(
        `/api/v1/batches/${encodeURIComponent(batch.id)}/seat-request`,
        `seat-withdraw-${batch.id}`,
        undefined,
        { successMessage: "Request withdrawn" },
      );
      patch(batch.id, null);
    } catch (caught) {
      setError(caught instanceof ClientApiError ? caught.message : "That didn't work. Try again.");
    } finally {
      setBusyId("");
    }
  }

  if (batches.length === 0) return null;

  return (
    <section
      className="mt-6 rounded-xl border border-border bg-muted/40 p-4"
      aria-labelledby="course-batches-heading"
    >
      <h3
        id="course-batches-heading"
        className="flex items-center gap-2 text-sm font-semibold text-foreground"
      >
        <UsersRound className="h-4 w-4 shrink-0" aria-hidden="true" />
        Join a batch
      </h3>
      <p className="mt-1 text-sm text-[var(--muted-foreground)]">
        Learn with a group on fixed dates. Ask for a seat and the academy confirms it.
      </p>

      <ul className="mt-3 divide-y divide-border">
        {batches.map((batch) => {
          const dates = datesOf(batch);
          const standing = standingText(batch);
          const status = batch.mine?.status;
          return (
            <li key={batch.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="font-medium text-foreground">{batch.name}</p>
                <p className="text-sm text-[var(--muted-foreground)]">
                  {[dates, seatsText(batch)].filter(Boolean).join(". ")}
                </p>
                {standing ? <p className="mt-1 text-sm text-foreground">{standing}</p> : null}
              </div>
              {status === "MEMBER" ? null : status === "PENDING" ? (
                <button
                  type="button"
                  disabled={busyId !== ""}
                  onClick={() => void withdraw(batch)}
                  className="rounded-lg border border-border px-3 py-2 text-sm font-semibold text-foreground transition-colors hover:bg-muted disabled:opacity-60"
                >
                  {busyId === batch.id ? "Saving…" : "Withdraw"}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busyId !== ""}
                  onClick={() => void ask(batch)}
                  className="rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground transition-transform active:scale-[0.98] disabled:opacity-60"
                >
                  {busyId === batch.id
                    ? "Sending…"
                    : batch.seatsLeft === 0
                      ? "Join the waitlist"
                      : "Ask for a seat"}
                </button>
              )}
            </li>
          );
        })}
      </ul>

      {error === null ? null : (
        <p role="alert" className="mt-2 text-sm font-medium text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}
