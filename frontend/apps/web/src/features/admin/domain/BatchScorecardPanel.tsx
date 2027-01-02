"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  fieldClassName,
  ghostButtonClassName,
  primaryButtonClassName,
} from "../../analytics/analytics-admin-shared";
import {
  fetchBatchScorecard,
  saveBatchScorecardMarks,
  saveBatchScorecardSettings,
  type Batch,
  type BatchScorecard,
  type ScorecardSettings,
} from "./admin-domain-api";
import { adminDomainCardClassName } from "./admin-domain-shared";
import { csvRow } from "../../../lib/export/csv";

type CriterionDraft = { key: string; label: string; description: string };
type Learner = BatchScorecard["learners"][number];

const DEFAULT_CRITERIA: CriterionDraft[] = [
  {
    key: "",
    label: "Risk management",
    description: "Sizes every trade to the plan and uses a stop.",
  },
  { key: "", label: "Trade plan", description: "Writes entry, exit and reason before the trade." },
  { key: "", label: "Journal", description: "Records every trade and what was learned." },
];

/** A criterion's key from its label: lower case words joined by hyphens. */
export function criterionKeyOf(label: string): string {
  return label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
}

function errorText(caught: unknown): string {
  return caught instanceof Error ? caught.message : "Something went wrong. Try again.";
}

function markText(value: number | null | undefined): string {
  return value == null ? "" : String(value);
}

/** Half marks between 0 and 10, or null when empty or out of range. */
function parseMark(text: string): number | null | "invalid" {
  const trimmed = text.trim();
  if (trimmed === "") return null;
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value < 0 || value > 10 || Math.round(value * 2) !== value * 2) {
    return "invalid";
  }
  return value;
}

function downloadReport(scorecard: BatchScorecard) {
  const criteria = scorecard.settings?.criteria ?? [];
  const header = ["Learner", "Email", ...criteria.map((c) => c.label), "Average", "Passed"];
  const rows = scorecard.learners.map((learner) => [
    learner.name,
    learner.email ?? "",
    ...criteria.map((c) => markText(learner.marks[c.key]?.score)),
    markText(learner.average),
    learner.passed ? "Yes" : "No",
  ]);
  // csvRow guards a leading =, +, - or @ in a learner's name from running as a formula.
  const text = [header, ...rows].map((row) => csvRow(row)).join("\n");
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  const fileStem = scorecard.batchName.replace(/[^\w-]+/g, "-").replace(/^-+|-+$/g, "") || "batch";
  link.download = `${fileStem}-scorecard.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

/**
 * A batch's class scorecard (competitor plan #20): the criteria and pass mark,
 * every learner's marks out of 10, and the class report. Reaching the pass
 * mark sends "Batch Scorecard passed" to automation, for an offer (plan #21).
 */
export function BatchScorecardPanel({ batch, onClose }: { batch: Batch; onClose: () => void }) {
  const [scorecard, setScorecard] = useState<BatchScorecard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editingSettings, setEditingSettings] = useState(false);
  const [criteria, setCriteria] = useState<CriterionDraft[]>(DEFAULT_CRITERIA);
  const [passMark, setPassMark] = useState("7");
  const [drafts, setDrafts] = useState<Record<string, Record<string, string>>>({});
  const [busy, setBusy] = useState("");

  const applyScorecard = useCallback((data: BatchScorecard) => {
    setScorecard(data);
    if (data.settings) {
      setCriteria(
        data.settings.criteria.map((c) => ({
          key: c.key,
          label: c.label,
          description: c.description ?? "",
        })),
      );
      setPassMark(String(data.settings.passMark));
    }
    setEditingSettings(!data.settings);
    setDrafts({});
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      applyScorecard((await fetchBatchScorecard(batch.id)).data);
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setLoading(false);
    }
  }, [applyScorecard, batch.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const settings = scorecard?.settings ?? null;

  async function saveSettings(event: React.SyntheticEvent) {
    event.preventDefault();
    const cleaned = criteria
      .map((c) => ({
        key: c.key || criterionKeyOf(c.label),
        label: c.label.trim(),
        description: c.description.trim() || null,
      }))
      .filter((c) => c.label);
    const mark = Number(passMark);
    if (cleaned.length === 0) {
      setError("Add at least one criterion.");
      return;
    }
    if (cleaned.some((c) => !c.key)) {
      setError("Each criterion needs a name with letters or numbers.");
      return;
    }
    if (new Set(cleaned.map((c) => c.key)).size !== cleaned.length) {
      setError("Two criteria have the same name.");
      return;
    }
    if (!Number.isFinite(mark) || mark < 0 || mark > 10 || Math.round(mark * 2) !== mark * 2) {
      setError("The pass mark is a number from 0 to 10, in half marks.");
      return;
    }
    setBusy("settings");
    setError("");
    try {
      const body: ScorecardSettings = { criteria: cleaned, passMark: mark };
      applyScorecard((await saveBatchScorecardSettings(batch.id, body)).data);
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy("");
    }
  }

  function draftOf(learner: Learner, key: string): string {
    return drafts[learner.membershipId]?.[key] ?? markText(learner.marks[key]?.score);
  }

  function rowChanged(learner: Learner): boolean {
    const row = drafts[learner.membershipId];
    if (!row) return false;
    return Object.entries(row).some(
      ([key, text]) => text.trim() !== markText(learner.marks[key]?.score),
    );
  }

  async function saveRow(learner: Learner) {
    if (!settings) return;
    const row = drafts[learner.membershipId] ?? {};
    const marks: Array<{ criterionKey: string; score: number | null }> = [];
    for (const criterion of settings.criteria) {
      if (!(criterion.key in row)) continue;
      const parsed = parseMark(row[criterion.key] ?? "");
      if (parsed === "invalid") {
        setError(`${criterion.label}: use a mark from 0 to 10, in half marks.`);
        return;
      }
      marks.push({ criterionKey: criterion.key, score: parsed });
    }
    if (marks.length === 0) return;
    setBusy(learner.membershipId);
    setError("");
    try {
      applyScorecard(
        (await saveBatchScorecardMarks(batch.id, { membershipId: learner.membershipId, marks }))
          .data,
      );
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy("");
    }
  }

  const summary = scorecard?.summary;
  const passRate = useMemo(
    () =>
      summary && summary.learners > 0
        ? Math.round((summary.passed / summary.learners) * 100)
        : null,
    [summary],
  );

  const labelClass = "mb-1 block text-sm font-medium text-[var(--admin-on-surface-variant)]";

  return (
    <section className={adminDomainCardClassName} aria-labelledby="scorecard-heading">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2
            id="scorecard-heading"
            className="text-lg font-semibold text-[var(--admin-on-surface)]"
          >
            Scorecard for {batch.name}
          </h2>
          <p className="mt-1 max-w-[65ch] text-sm text-[var(--admin-on-surface-variant)]">
            Mark each learner out of 10 on every criterion. When their average reaches the pass
            mark, they pass, and{" "}
            <Link
              href="/admin/automation"
              className="font-semibold text-[var(--admin-primary)] hover:underline"
            >
              automation
            </Link>{" "}
            can send them an offer or a reward code (trigger &quot;Batch Scorecard passed&quot;).
          </p>
        </div>
        <div className="flex gap-2">
          {scorecard && settings ? (
            <button
              type="button"
              className={ghostButtonClassName}
              onClick={() => {
                downloadReport(scorecard);
              }}
            >
              Download report
            </button>
          ) : null}
          <button type="button" className={ghostButtonClassName} onClick={onClose}>
            Close
          </button>
        </div>
      </div>

      {error ? (
        <p role="alert" className="mt-3 text-sm text-[var(--admin-danger)]">
          {error}
        </p>
      ) : null}

      {loading ? (
        <p className="mt-4 text-sm text-[var(--admin-on-surface-variant)]">Loading…</p>
      ) : !scorecard ? null : (
        <>
          {summary && settings ? (
            <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                ["Learners", String(summary.learners)],
                ["Fully marked", String(summary.fullyMarked)],
                ["Passed", passRate === null ? "0" : `${summary.passed} (${passRate}%)`],
                [
                  "Class average",
                  summary.classAverage === null ? "None yet" : `${summary.classAverage} / 10`,
                ],
              ].map(([label, value]) => (
                <div key={label} className="rounded-xl bg-[var(--admin-surface-low)] p-3">
                  <dt className="text-xs text-[var(--admin-on-surface-variant)]">{label}</dt>
                  <dd className="mt-1 text-lg font-semibold tabular-nums text-[var(--admin-on-surface)]">
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
          ) : null}

          {editingSettings ? (
            <form className="mt-5 space-y-3" onSubmit={(e) => void saveSettings(e)}>
              <h3 className="text-base font-semibold text-[var(--admin-on-surface)]">
                Criteria and pass mark
              </h3>
              {criteria.map((criterion, index) => (
                <div key={index} className="grid gap-2 sm:grid-cols-[1fr_2fr_auto]">
                  <label className="block">
                    <span className={labelClass}>Criterion {index + 1}</span>
                    <input
                      className={fieldClassName}
                      value={criterion.label}
                      maxLength={80}
                      onChange={(e) => {
                        const value = e.target.value;
                        setCriteria((current) =>
                          current.map((c, i) => (i === index ? { ...c, label: value } : c)),
                        );
                      }}
                    />
                  </label>
                  <label className="block">
                    <span className={labelClass}>What a 10 looks like</span>
                    <input
                      className={fieldClassName}
                      value={criterion.description}
                      maxLength={300}
                      onChange={(e) => {
                        const value = e.target.value;
                        setCriteria((current) =>
                          current.map((c, i) => (i === index ? { ...c, description: value } : c)),
                        );
                      }}
                    />
                  </label>
                  <div className="flex items-end">
                    <button
                      type="button"
                      className={ghostButtonClassName}
                      disabled={criteria.length <= 1}
                      onClick={() => {
                        setCriteria((current) => current.filter((_, i) => i !== index));
                      }}
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ))}
              <div className="flex flex-wrap items-end gap-3">
                <button
                  type="button"
                  className={ghostButtonClassName}
                  disabled={criteria.length >= 12}
                  onClick={() => {
                    setCriteria((current) => [...current, { key: "", label: "", description: "" }]);
                  }}
                >
                  Add criterion
                </button>
                <label className="block w-40">
                  <span className={labelClass}>Pass mark (average)</span>
                  <input
                    className={fieldClassName}
                    type="number"
                    min={0}
                    max={10}
                    step={0.5}
                    value={passMark}
                    onChange={(e) => {
                      setPassMark(e.target.value);
                    }}
                  />
                </label>
              </div>
              {settings ? (
                <p className="text-xs text-[var(--admin-on-surface-variant)]">
                  Removing a criterion deletes its marks. A learner who already passed stays passed.
                </p>
              ) : null}
              <div className="flex gap-2">
                <button type="submit" className={primaryButtonClassName} disabled={busy !== ""}>
                  {busy === "settings" ? "Saving…" : "Save scorecard"}
                </button>
                {settings ? (
                  <button
                    type="button"
                    className={ghostButtonClassName}
                    onClick={() => {
                      applyScorecard(scorecard);
                    }}
                  >
                    Cancel
                  </button>
                ) : null}
              </div>
            </form>
          ) : settings ? (
            <div className="mt-4 flex flex-wrap items-center gap-3 text-sm text-[var(--admin-on-surface-variant)]">
              <span>
                {settings.criteria.length} criteria. Pass mark {settings.passMark} / 10.
              </span>
              <button
                type="button"
                className={ghostButtonClassName}
                onClick={() => {
                  setEditingSettings(true);
                }}
              >
                Edit criteria
              </button>
            </div>
          ) : null}

          {settings && !editingSettings ? (
            scorecard.learners.length === 0 ? (
              <p className="mt-4 text-sm text-[var(--admin-on-surface-variant)]">
                No learners in this batch yet. Approve seat requests or assign members first.
              </p>
            ) : (
              <div className="mt-4 overflow-x-auto rounded-xl border border-[var(--admin-border)]">
                <table className="min-w-full text-sm">
                  <thead className="bg-[var(--admin-surface-low)] text-left text-[var(--admin-on-surface-variant)]">
                    <tr>
                      <th scope="col" className="px-3 py-2 font-medium">
                        Learner
                      </th>
                      {settings.criteria.map((c) => (
                        <th
                          key={c.key}
                          scope="col"
                          className="px-3 py-2 font-medium"
                          title={c.description ?? undefined}
                        >
                          {c.label}
                          <span className="block text-xs font-normal tabular-nums">
                            {markText(summary?.criterionAverages[c.key])
                              ? `class avg ${markText(summary?.criterionAverages[c.key])}`
                              : "no marks yet"}
                          </span>
                        </th>
                      ))}
                      <th scope="col" className="px-3 py-2 font-medium">
                        Average
                      </th>
                      <th scope="col" className="px-3 py-2 font-medium">
                        <span className="sr-only">Save</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--admin-border)]">
                    {scorecard.learners.map((learner) => (
                      <tr key={learner.membershipId}>
                        <th
                          scope="row"
                          className="px-3 py-2 text-left font-medium text-[var(--admin-on-surface)]"
                        >
                          {learner.name}
                          {learner.passed ? (
                            <span className="ml-2 rounded-full bg-[var(--admin-success)]/15 px-2 py-0.5 text-xs font-semibold text-[var(--admin-success)]">
                              Passed
                            </span>
                          ) : null}
                        </th>
                        {settings.criteria.map((c) => (
                          <td key={c.key} className="px-3 py-2">
                            <label>
                              <span className="sr-only">
                                {c.label} for {learner.name}, out of 10
                              </span>
                              <input
                                className={`${fieldClassName} w-20 tabular-nums`}
                                inputMode="decimal"
                                value={draftOf(learner, c.key)}
                                placeholder="0-10"
                                onChange={(e) => {
                                  const value = e.target.value;
                                  setDrafts((current) => ({
                                    ...current,
                                    [learner.membershipId]: {
                                      ...current[learner.membershipId],
                                      [c.key]: value,
                                    },
                                  }));
                                }}
                              />
                            </label>
                          </td>
                        ))}
                        <td className="px-3 py-2 tabular-nums text-[var(--admin-on-surface)]">
                          {learner.average === null
                            ? `${learner.markedCount} of ${settings.criteria.length} marked`
                            : learner.average}
                        </td>
                        <td className="px-3 py-2">
                          <button
                            type="button"
                            className={primaryButtonClassName}
                            disabled={busy !== "" || !rowChanged(learner)}
                            onClick={() => void saveRow(learner)}
                          >
                            {busy === learner.membershipId ? "Saving…" : "Save"}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : null}
        </>
      )}
    </section>
  );
}
