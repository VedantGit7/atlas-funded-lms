"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2, Circle, MinusCircle, Rocket } from "lucide-react";
import {
  GO_LIVE_GROUPS,
  type GoLiveChecklistResponse,
  type GoLiveItem,
} from "@atlas/contracts/admin/go-live-checklist.contract";
import { ClientApiError, clientApi } from "../../../lib/client-api";

type Checklist = GoLiveChecklistResponse["data"];

function StatusIcon({ status }: { status: GoLiveItem["status"] }) {
  if (status === "done") {
    return (
      <CheckCircle2 className="h-5 w-5 shrink-0 text-[var(--admin-success)]" aria-hidden="true" />
    );
  }
  if (status === "todo") {
    return <Circle className="h-5 w-5 shrink-0 text-[var(--admin-warning)]" aria-hidden="true" />;
  }
  return (
    <MinusCircle
      className="h-5 w-5 shrink-0 text-[var(--admin-on-surface-variant)]"
      aria-hidden="true"
    />
  );
}

const STATUS_WORDS: Record<GoLiveItem["status"], string> = {
  done: "Done",
  todo: "To do",
  not_needed: "Not needed",
  skipped: "Skipped",
};

function ItemRow({
  item,
  busy,
  onSkip,
}: {
  item: GoLiveItem;
  busy: boolean;
  onSkip: (skipped: boolean) => void;
}) {
  const muted = item.status === "skipped" || item.status === "not_needed";
  return (
    <li className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:gap-4">
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <StatusIcon status={item.status} />
        <div className="min-w-0">
          <p
            className={`text-sm font-semibold ${muted ? "text-[var(--admin-on-surface-variant)]" : "text-[var(--admin-on-surface)]"}`}
          >
            {item.title}
            <span className="sr-only">: {STATUS_WORDS[item.status]}</span>
          </p>
          <p className="mt-0.5 text-sm text-[var(--admin-on-surface-variant)]">{item.detail}</p>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-3 pl-8 sm:pl-0">
        {item.status === "todo" && item.canSkip ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              onSkip(true);
            }}
            className="text-sm font-medium text-[var(--admin-on-surface-variant)] underline-offset-4 hover:text-[var(--admin-on-surface)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-primary)]/40 disabled:opacity-50"
          >
            Skip
          </button>
        ) : null}
        {item.status === "skipped" ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              onSkip(false);
            }}
            className="text-sm font-medium text-[var(--admin-on-surface-variant)] underline-offset-4 hover:text-[var(--admin-on-surface)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-primary)]/40 disabled:opacity-50"
          >
            Undo skip
          </button>
        ) : null}
        {item.href && item.actionLabel ? (
          <Link
            href={item.href}
            prefetch={false}
            className={
              item.status === "todo"
                ? "inline-flex items-center gap-1.5 rounded-lg bg-[var(--admin-primary)] px-3.5 py-2 text-sm font-semibold text-[var(--admin-on-primary)] transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-primary)]/40"
                : "inline-flex items-center gap-1.5 rounded-lg border border-[var(--admin-border)] px-3.5 py-2 text-sm font-medium text-[var(--admin-on-surface)] transition-colors hover:bg-[var(--admin-surface-high)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-primary)]/40"
            }
          >
            {item.actionLabel}
            {item.status === "todo" ? <ArrowRight className="h-4 w-4" aria-hidden="true" /> : null}
          </Link>
        ) : null}
      </div>
    </li>
  );
}

/**
 * "Get ready to launch" on the admin dashboard (QA review 1 6.1; review 2
 * 4.4; S3.8): every setting an academy needs before learners arrive, read
 * live, each linking to where it's set. Items that don't apply can be
 * skipped. Once everything is done it folds into one line.
 */
export function GoLiveChecklist({ initial }: { initial: Checklist }) {
  const headingId = useId();
  const [checklist, setChecklist] = useState<Checklist>(initial);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const ready = checklist.completed >= checklist.total;
  const [open, setOpen] = useState(!ready);
  const percent =
    checklist.total === 0 ? 100 : Math.round((checklist.completed / checklist.total) * 100);

  async function setSkipped(key: GoLiveItem["key"], skipped: boolean) {
    setBusyKey(key);
    setError(null);
    try {
      const response = await clientApi.put<GoLiveChecklistResponse>(
        `/api/v1/admin/go-live-checklist/${key}`,
        { skipped },
        "go-live-skip",
      );
      setChecklist(response.data);
    } catch (caught) {
      setError(caught instanceof ClientApiError ? caught.message : "That didn't save. Try again.");
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <section
      aria-labelledby={headingId}
      className="overflow-hidden rounded-2xl border border-[var(--admin-border)] bg-[var(--admin-surface)] shadow-lg"
    >
      <div className="flex flex-col gap-4 px-5 py-5 sm:flex-row sm:items-center sm:justify-between md:px-6">
        <div className="flex items-start gap-3">
          <span
            aria-hidden="true"
            className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[color-mix(in_srgb,var(--admin-primary)_14%,var(--admin-surface))] text-[var(--admin-primary)]"
          >
            <Rocket className="h-5 w-5" />
          </span>
          <div>
            <h2 id={headingId} className="text-lg font-bold text-[var(--admin-on-surface)]">
              {ready ? "Your academy is ready to launch" : "Get ready to launch"}
            </h2>
            <p className="text-sm text-[var(--admin-on-surface-variant)]">
              {ready
                ? "Everything learners need is set up."
                : `${String(checklist.completed)} of ${String(checklist.total)} done. Finish these before learners arrive.`}
            </p>
          </div>
        </div>
        {ready ? (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => {
              setOpen((current) => !current);
            }}
            className="self-start rounded-lg border border-[var(--admin-border)] px-3.5 py-2 text-sm font-medium text-[var(--admin-on-surface)] hover:bg-[var(--admin-surface-high)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-primary)]/40 sm:self-auto"
          >
            {open ? "Hide checklist" : "Show checklist"}
          </button>
        ) : null}
      </div>

      <div className="px-5 pb-5 md:px-6">
        <div
          className="h-2 w-full overflow-hidden rounded-full bg-[var(--admin-surface-high)]"
          role="progressbar"
          aria-valuenow={percent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Launch checklist progress"
        >
          <div
            className="h-full rounded-full bg-[var(--admin-success)] transition-[width] motion-reduce:transition-none"
            style={{ width: `${String(percent)}%` }}
          />
        </div>
      </div>

      {error ? (
        <p
          role="alert"
          className="border-t border-[var(--admin-border)] px-5 py-3 text-sm text-[var(--admin-danger)] md:px-6"
        >
          {error}
        </p>
      ) : null}

      {open ? (
        <div className="border-t border-[var(--admin-border)]">
          {GO_LIVE_GROUPS.map((group) => {
            const items = checklist.items.filter((entry) => entry.group === group.key);
            if (items.length === 0) return null;
            return (
              <div key={group.key}>
                <h3 className="bg-[var(--admin-surface-high)]/40 px-5 py-2 text-xs font-semibold uppercase tracking-wide text-[var(--admin-on-surface-variant)] md:px-6">
                  {group.title}
                </h3>
                <ul className="divide-y divide-[var(--admin-border)]">
                  {items.map((entry) => (
                    <ItemRow
                      key={entry.key}
                      item={entry}
                      busy={busyKey === entry.key}
                      onSkip={(skipped) => {
                        void setSkipped(entry.key, skipped);
                      }}
                    />
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}
