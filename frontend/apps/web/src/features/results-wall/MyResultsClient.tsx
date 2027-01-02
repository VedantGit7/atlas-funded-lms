"use client";

import Link from "next/link";
import { useState } from "react";
import { ImageUp, Trophy } from "lucide-react";
import type { MyResult } from "@atlas/contracts/results-wall/results-wall.schemas";
import { ClientApiError, clientApi } from "../../lib/client-api";
import {
  NAME_DISPLAYS,
  RESULT_KINDS,
  RESULTS_DISCLAIMER,
  kindLabel,
  shownNameOf,
  type NameDisplay,
  type ResultKind,
} from "./results-wall-model";

type SignedUpload = {
  data: {
    asset: { id: string };
    upload: { url: string; method: string; requiredHeaders: Record<string, string> };
  };
};

const STATUS_TEXT: Record<MyResult["status"], string> = {
  PENDING: "Waiting for review",
  APPROVED: "On the results wall",
  DECLINED: "Not accepted",
  WITHDRAWN: "Taken down",
};

const fieldClass =
  "w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-primary";
const labelClass = "mb-1 block text-sm font-medium text-foreground";

function errorText(caught: unknown): string {
  return caught instanceof ClientApiError ? caught.message : "That didn't work. Try again.";
}

/**
 * Share a result with a private proof screenshot (competitor plan #17). Staff
 * check it; once approved it shows on the public results page under the name
 * the learner picks here, which they can change at any time.
 */
export function MyResultsClient({
  initialItems,
  displayName,
}: {
  initialItems: MyResult[];
  displayName: string | null;
}) {
  const [items, setItems] = useState(initialItems);
  const [kind, setKind] = useState<ResultKind>("challenge_passed");
  const [headline, setHeadline] = useState("");
  const [story, setStory] = useState("");
  const [achievedOn, setAchievedOn] = useState("");
  const [nameDisplay, setNameDisplay] = useState<NameDisplay>("first_name");
  const [proof, setProof] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rowBusy, setRowBusy] = useState("");
  const today = new Date().toISOString().slice(0, 10);

  async function uploadProof(file: File): Promise<string> {
    const signed = await clientApi.post<SignedUpload>(
      "/api/v1/me/results/proof-upload",
      { fileName: file.name, contentType: file.type, sizeBytes: file.size },
      "result-proof-upload",
      { silent: true },
    );
    const put = await fetch(signed.data.upload.url, {
      method: signed.data.upload.method,
      headers: signed.data.upload.requiredHeaders,
      body: file,
    });
    if (!put.ok) throw new Error("The screenshot didn't upload. Try again.");
    return signed.data.asset.id;
  }

  async function share(event: React.SyntheticEvent) {
    event.preventDefault();
    if (headline.trim().length < 3) {
      setError("Give your result a headline of at least 3 characters.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const proofAssetReferenceId = proof ? await uploadProof(proof) : null;
      const created = await clientApi.post<{ data: MyResult }>(
        "/api/v1/me/results",
        {
          kind,
          headline: headline.trim(),
          story: story.trim() || null,
          achievedOn: achievedOn || null,
          proofAssetReferenceId,
          nameDisplay,
        },
        "result-create",
        { successMessage: "Sent for review. We'll tell you when it's checked." },
      );
      setItems((current) => [created.data, ...current]);
      setHeadline("");
      setStory("");
      setAchievedOn("");
      setProof(null);
    } catch (caught) {
      setError(
        caught instanceof Error && !(caught instanceof ClientApiError)
          ? caught.message
          : errorText(caught),
      );
    } finally {
      setBusy(false);
    }
  }

  async function changeName(item: MyResult, value: NameDisplay) {
    setRowBusy(item.id);
    try {
      const updated = await clientApi.patch<{ data: MyResult }>(
        `/api/v1/me/results/${encodeURIComponent(item.id)}`,
        { nameDisplay: value },
        `result-name-${item.id}`,
        { successMessage: "Name updated" },
      );
      setItems((current) => current.map((entry) => (entry.id === item.id ? updated.data : entry)));
    } catch {
      // The client shows the error.
    } finally {
      setRowBusy("");
    }
  }

  async function withdraw(item: MyResult) {
    setRowBusy(item.id);
    try {
      await clientApi.delete(
        `/api/v1/me/results/${encodeURIComponent(item.id)}`,
        `result-withdraw-${item.id}`,
        undefined,
        { successMessage: item.status === "APPROVED" ? "Taken off the wall" : "Withdrawn" },
      );
      setItems((current) => current.filter((entry) => entry.id !== item.id));
    } catch {
      // The client shows the error.
    } finally {
      setRowBusy("");
    }
  }

  return (
    <div className="mx-auto grid w-full max-w-5xl gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <form
        className="space-y-4 rounded-2xl border border-border bg-card p-5"
        onSubmit={(e) => void share(e)}
        aria-labelledby="share-result-heading"
      >
        <div>
          <h2 id="share-result-heading" className="text-base font-bold text-foreground">
            Share a result
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            We check your proof, then it can go on the{" "}
            <Link href="/results" className="font-semibold text-primary hover:underline">
              results wall
            </Link>
            . Your screenshot is never shown there.
          </p>
        </div>

        <label className="block">
          <span className={labelClass}>What happened</span>
          <select
            className={fieldClass}
            value={kind}
            onChange={(e) => {
              setKind(e.target.value as ResultKind);
            }}
          >
            {RESULT_KINDS.map((entry) => (
              <option key={entry.value} value={entry.value}>
                {entry.label}
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className={labelClass}>Headline</span>
          <input
            className={fieldClass}
            value={headline}
            maxLength={120}
            required
            placeholder="Passed my first evaluation"
            onChange={(e) => {
              setHeadline(e.target.value);
            }}
          />
        </label>

        <label className="block">
          <span className={labelClass}>Your story (optional)</span>
          <textarea
            className={`${fieldClass} min-h-24`}
            value={story}
            maxLength={1000}
            placeholder="What helped, and what you'd tell someone starting out"
            onChange={(e) => {
              setStory(e.target.value);
            }}
          />
        </label>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className={labelClass}>Date (optional)</span>
            <input
              className={fieldClass}
              type="date"
              max={today}
              value={achievedOn}
              onChange={(e) => {
                setAchievedOn(e.target.value);
              }}
            />
          </label>
          <label className="block">
            <span className={labelClass}>Show my name as</span>
            <select
              className={fieldClass}
              value={nameDisplay}
              onChange={(e) => {
                setNameDisplay(e.target.value as NameDisplay);
              }}
            >
              {NAME_DISPLAYS.map((entry) => (
                <option key={entry.value} value={entry.value}>
                  {entry.label}: {shownNameOf(displayName, entry.value)}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div>
          <span className={labelClass}>Proof screenshot (recommended)</span>
          <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-dashed border-border px-3 py-3 text-sm text-muted-foreground hover:bg-muted/50">
            <ImageUp className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span className="min-w-0 truncate">
              {proof ? proof.name : "PNG, JPG or WebP. Only staff see it."}
            </span>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="sr-only"
              onChange={(e) => {
                setProof(e.target.files?.[0] ?? null);
              }}
            />
          </label>
          <p className="mt-1 text-xs text-muted-foreground">
            Cover account numbers before you upload. Results without proof take longer to check.
          </p>
        </div>

        {error ? (
          <p role="alert" className="text-sm font-medium text-destructive">
            {error}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={busy}
          className="rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-transform active:scale-[0.98] disabled:opacity-60"
        >
          {busy ? "Sending…" : "Send for review"}
        </button>
        <p className="text-xs text-muted-foreground">{RESULTS_DISCLAIMER}</p>
      </form>

      <section aria-labelledby="my-results-heading">
        <h2 id="my-results-heading" className="text-base font-bold text-foreground">
          Your results
        </h2>
        {items.length === 0 ? (
          <div className="mt-3 rounded-2xl border border-dashed border-border p-6 text-center">
            <Trophy className="mx-auto h-7 w-7 text-muted-foreground" aria-hidden="true" />
            <p className="mt-2 text-sm text-muted-foreground">
              Nothing shared yet. Passed a challenge or hit a milestone? Share it here.
            </p>
          </div>
        ) : (
          <ul className="mt-3 space-y-3">
            {items.map((item) => (
              <li key={item.id} className="rounded-2xl border border-border bg-card p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-primary">{kindLabel(item.kind)}</p>
                    <p className="mt-0.5 font-semibold text-foreground">{item.headline}</p>
                  </div>
                  <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-foreground">
                    {STATUS_TEXT[item.status]}
                  </span>
                </div>
                {item.reviewNote ? (
                  <p className="mt-2 text-sm text-muted-foreground">
                    Note from the academy: {item.reviewNote}
                  </p>
                ) : null}
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <label className="text-sm">
                    <span className="sr-only">Show my name as</span>
                    <select
                      className="rounded-lg border border-border bg-background px-2 py-1.5 text-sm text-foreground"
                      value={item.nameDisplay}
                      disabled={rowBusy === item.id || item.status === "DECLINED"}
                      onChange={(e) => void changeName(item, e.target.value as NameDisplay)}
                    >
                      {NAME_DISPLAYS.map((entry) => (
                        <option key={entry.value} value={entry.value}>
                          Shown as {shownNameOf(displayName, entry.value)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    disabled={rowBusy === item.id}
                    className="rounded-lg border border-border px-3 py-1.5 text-sm text-foreground hover:bg-muted disabled:opacity-60"
                    onClick={() => void withdraw(item)}
                  >
                    {item.status === "APPROVED" ? "Take it down" : "Withdraw"}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
