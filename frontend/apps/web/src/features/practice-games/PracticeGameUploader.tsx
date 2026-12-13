"use client";

import { useId, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, Eye, Loader2, Plus, RotateCcw, Trash2, X } from "lucide-react";
import type { PracticeSet } from "@atlas/contracts/practice-games/practice-games.schemas";
import {
  fieldClassName,
  outlineButtonClassName,
  primaryButtonClassName,
} from "../../app/admin/branding/_components/branding-admin-shared";
import { AdminConfirmDialog } from "../../components/shells/admin/AdminConfirmDialog";
import { formatItemRegistryApiError, type ItemTypeDto } from "../item-registry/api";
import { importedItemIds } from "../item-registry/import/imported-items";
import { ItemImportWizard } from "../item-registry/import/item-import-wizard";
import type { ImportOutcome } from "../item-registry/import/run-import";
import { practiceGamesApi, type PracticeGamesResponse } from "./practice-games-api";
import type { PracticeGame } from "@atlas/contracts/practice-games/practice-games.schemas";
import { countLabel, requirePracticeGameConfig } from "./practice-games-config";
import { PracticeSetPreviewDialog } from "./PracticeSetPreviewDialog";

type Phase =
  | { kind: "upload" }
  | { kind: "adding" }
  /** `added` is set when the upload went into a set that already existed. */
  | { kind: "added"; set: PracticeSet; added: number | null }
  | { kind: "failed"; outcome: ImportOutcome; message: string };

const cardClass =
  "space-y-4 rounded-xl border border-[var(--admin-border)] bg-[var(--admin-surface)] p-5 shadow-sm";
const labelClass = "mb-1 block text-sm font-medium text-[var(--admin-on-surface)]";
const hintClass = "mt-1 text-xs text-[var(--admin-on-surface-variant)]";

/** The file's name without ".xlsx", for a set nobody named. */
function nameFromFile(fileName: string): string {
  const stem = fileName.replace(/\.xlsx$/i, "").trim();
  return (stem || "Uploaded questions").slice(0, 120);
}

/** One line on how learners have done with a set. */
function setResults(set: PracticeSet): string {
  const { learners, answers, correct } = set.stats;
  if (answers === 0) return "Not played yet";
  const rate = Math.round((correct / answers) * 100);
  return `${countLabel(learners, { one: "learner", many: "learners" })} played · ${String(rate)}% of ${countLabel(answers, { one: "answer", many: "answers" })} right`;
}

function addedOn(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/**
 * Studio › Practice games › one game (owner, 11 Dec 2026): name the set and
 * pick who plays it, download the game's template, upload it, and the
 * questions are live in the game. Below, the game's sets, each of which can
 * be switched off or deleted.
 */
export function PracticeGameUploader({
  game,
  itemTypes,
  initial,
}: {
  game: PracticeGame;
  itemTypes: ItemTypeDto[];
  initial: PracticeGamesResponse["data"];
}) {
  // Looked up here: the config holds an icon, which can't cross from the server page.
  const config = requirePracticeGameConfig(game);
  const nameId = useId();
  const courseId = useId();
  const [data, setData] = useState(initial);
  const [setName, setSetName] = useState("");
  const [setCourse, setSetCourse] = useState("");
  const [phase, setPhase] = useState<Phase>({ kind: "upload" });
  const [session, setSession] = useState(0);
  const [wizardBusy, setWizardBusy] = useState(false);
  const [rowBusy, setRowBusy] = useState<string | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<PracticeSet | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  /** The set an upload goes into, instead of a new set. */
  const [addToId, setAddToId] = useState<string | null>(null);
  /** Keeps a new set off so it can be previewed before learners see it. */
  const [previewFirst, setPreviewFirst] = useState(false);
  const [previewing, setPreviewing] = useState<PracticeSet | null>(null);
  const topRef = useRef<HTMLElement>(null);

  const sets = data.sets.filter((set) => set.game === config.game);
  const addTo = sets.find((set) => set.id === addToId) ?? null;
  // The set just uploaded, as it is now: it can be switched on or off below.
  const addedSet =
    phase.kind === "added" ? (sets.find((set) => set.id === phase.set.id) ?? phase.set) : null;
  const formLocked = wizardBusy || phase.kind === "adding";

  async function refresh() {
    try {
      const response = await practiceGamesApi.list();
      setData(response.data);
    } catch {
      // The list stays as it was; each action already says how it went.
    }
  }

  async function addToGame(outcome: ImportOutcome) {
    const itemIds = importedItemIds(outcome.results);
    if (itemIds.length === 0) {
      setPhase({
        kind: "failed",
        outcome,
        message: "Nothing was added: no row of the file was a complete question.",
      });
      return;
    }
    setPhase({ kind: "adding" });
    // The wizard is gone once the import is done; it can't say it's idle any more.
    setWizardBusy(false);
    if (addTo) {
      try {
        const response = await practiceGamesApi.addQuestions(addTo.id, { itemIds });
        setPhase({ kind: "added", set: response.data.set, added: response.data.added });
        setAddToId(null);
        await refresh();
      } catch (error) {
        setPhase({ kind: "failed", outcome, message: formatItemRegistryApiError(error) });
      }
      return;
    }
    try {
      const response = await practiceGamesApi.createSet({
        game: config.game,
        title: setName.trim() || nameFromFile(outcome.batch.fileName),
        courseId: setCourse || null,
        itemIds,
        live: !previewFirst,
      });
      setPhase({ kind: "added", set: response.data, added: null });
      await refresh();
    } catch (error) {
      setPhase({ kind: "failed", outcome, message: formatItemRegistryApiError(error) });
    }
  }

  function startOver() {
    setPhase({ kind: "upload" });
    setSetName("");
    setAddToId(null);
    setSession((current) => current + 1);
  }

  /** Points the upload at an existing set and brings the upload into view. */
  function startAdding(set: PracticeSet) {
    setPhase({ kind: "upload" });
    setAddToId(set.id);
    setNotice(null);
    setSession((current) => current + 1);
    topRef.current?.scrollIntoView({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      block: "start",
    });
  }

  async function updateSet(set: PracticeSet, body: { live?: boolean; courseId?: string | null }) {
    setRowBusy(set.id);
    setRowError(null);
    setNotice(null);
    try {
      const response = await practiceGamesApi.updateSet(set.id, body);
      setData((current) => ({
        ...current,
        sets: current.sets.map((entry) => (entry.id === set.id ? response.data : entry)),
      }));
      await refresh();
    } catch (error) {
      setRowError(formatItemRegistryApiError(error));
    } finally {
      setRowBusy(null);
    }
  }

  async function confirmDelete() {
    if (!deleting) return;
    setDeleteBusy(true);
    setDeleteError(null);
    try {
      const response = await practiceGamesApi.deleteSet(deleting.id);
      const { questionsDeleted, questionsKept } = response.data;
      setNotice(
        questionsKept > 0
          ? `Deleted “${deleting.title}”. ${countLabel(questionsDeleted, config.rowNoun)} deleted; ${countLabel(questionsKept, config.rowNoun)} kept in the question bank because learners have answered them or something else uses them.`
          : `Deleted “${deleting.title}” and its ${countLabel(questionsDeleted, config.rowNoun)}.`,
      );
      if (phase.kind === "added" && phase.set.id === deleting.id) startOver();
      setDeleting(null);
      await refresh();
    } catch (error) {
      setDeleteError(formatItemRegistryApiError(error));
    } finally {
      setDeleteBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <section
        ref={topRef}
        className={`${cardClass} scroll-mt-24`}
        aria-labelledby="practice-set-details"
      >
        {addTo ? (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <h2 id="practice-set-details" className="text-base font-semibold">
                Adding {config.rowNoun.many} to “{addTo.title}”
              </h2>
              <p className={hintClass}>
                Upload the template below. The new {config.rowNoun.many} join this set
                {addTo.live
                  ? ` and go live straight away for ${addTo.courseTitle ? `learners in ${addTo.courseTitle}` : "every learner"}.`
                  : ". The set is switched off, so learners see them once you switch it on."}
              </p>
            </div>
            <button
              type="button"
              disabled={formLocked}
              className={`${outlineButtonClassName} inline-flex shrink-0 items-center gap-1.5`}
              onClick={startOver}
            >
              <X className="h-4 w-4" aria-hidden="true" />
              Make a new set instead
            </button>
          </div>
        ) : (
          <>
            <h2 id="practice-set-details" className="text-base font-semibold">
              Where the {config.rowNoun.many} go
            </h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor={nameId} className={labelClass}>
                  Set name
                </label>
                <input
                  id={nameId}
                  type="text"
                  maxLength={120}
                  value={setName}
                  disabled={formLocked}
                  onChange={(event) => {
                    setSetName(event.target.value);
                  }}
                  placeholder="For example: Risk basics"
                  className={fieldClassName}
                />
                <p className={hintClass}>
                  Learners see this name in Practice. Leave it empty to use the file&apos;s name.
                </p>
              </div>
              <div>
                <label htmlFor={courseId} className={labelClass}>
                  Who plays it
                </label>
                <select
                  id={courseId}
                  value={setCourse}
                  disabled={formLocked}
                  onChange={(event) => {
                    setSetCourse(event.target.value);
                  }}
                  className={fieldClassName}
                >
                  <option value="">All learners</option>
                  {data.courses.map((course) => (
                    <option key={course.id} value={course.id}>
                      Learners in {course.title}
                    </option>
                  ))}
                </select>
                <p className={hintClass}>
                  Linked to a course, the set shows only to learners enrolled in that course.
                </p>
              </div>
            </div>
            <label className="flex items-start gap-2.5 text-sm text-[var(--admin-on-surface)]">
              <input
                type="checkbox"
                checked={previewFirst}
                disabled={formLocked}
                onChange={(event) => {
                  setPreviewFirst(event.target.checked);
                }}
                className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--admin-primary)]"
              />
              <span>
                Let me preview it before learners see it
                <span className="block text-xs text-[var(--admin-on-surface-variant)]">
                  The set stays off until you switch it on.
                </span>
              </span>
            </label>
          </>
        )}
      </section>

      {phase.kind === "upload" ? (
        <ItemImportWizard
          key={session}
          itemTypes={itemTypes}
          initialType={null}
          lockedType={config.template}
          importButtonLabel={(count) =>
            addTo
              ? `Add ${countLabel(count, config.rowNoun)} to “${addTo.title}”`
              : previewFirst
                ? `Import ${countLabel(count, config.rowNoun)} to preview`
                : `Import and publish ${countLabel(count, config.rowNoun)}`
          }
          onImported={(outcome) => {
            void addToGame(outcome);
          }}
          onBusyChange={setWizardBusy}
        />
      ) : phase.kind === "adding" ? (
        <p
          className={`${cardClass} flex items-center gap-2 text-sm text-[var(--admin-on-surface)]`}
          aria-live="polite"
        >
          <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" />
          Adding the {config.rowNoun.many} to {config.name}…
        </p>
      ) : phase.kind === "added" && addedSet ? (
        <section
          className={`${cardClass} border-[var(--admin-success)]/40`}
          aria-live="polite"
          aria-labelledby="practice-set-added"
        >
          <p
            id="practice-set-added"
            className="flex items-start gap-2 text-sm font-semibold text-[var(--admin-on-surface)]"
          >
            <CheckCircle2
              className="mt-0.5 h-5 w-5 shrink-0 text-[var(--admin-success)]"
              aria-hidden="true"
            />
            {phase.added === null
              ? `“${addedSet.title}” is ${addedSet.live ? "live" : "ready to preview"} in ${config.name} with ${countLabel(addedSet.questionCount, config.rowNoun)}.`
              : `${countLabel(phase.added, config.rowNoun)} added to “${addedSet.title}”, which now has ${countLabel(addedSet.questionCount, config.rowNoun)}.`}
          </p>
          <p className="text-sm text-[var(--admin-on-surface-variant)]">
            {!addedSet.live
              ? "The set is off, so learners don't see it yet."
              : addedSet.courseTitle
                ? `Learners enrolled in ${addedSet.courseTitle} can play it now.`
                : "Every learner can play it now."}
            {phase.added === null ? " To undo the upload, delete the set below." : ""}
          </p>
          <div className="flex flex-wrap gap-2">
            {addedSet.live ? null : (
              <button
                type="button"
                className={primaryButtonClassName}
                disabled={rowBusy === addedSet.id}
                onClick={() => {
                  void updateSet(addedSet, { live: true });
                }}
              >
                Make it live
              </button>
            )}
            <button
              type="button"
              className={`${outlineButtonClassName} inline-flex items-center gap-1.5`}
              onClick={() => {
                setPreviewing(addedSet);
              }}
            >
              <Eye className="h-4 w-4" aria-hidden="true" />
              Preview
            </button>
            <button
              type="button"
              className={`${outlineButtonClassName} inline-flex items-center gap-1.5`}
              onClick={startOver}
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              Upload another file
            </button>
          </div>
        </section>
      ) : phase.kind === "failed" ? (
        <section className={cardClass}>
          <p role="alert" className="flex items-start gap-2 text-sm text-[var(--admin-danger)]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            {phase.message}
          </p>
          <div className="flex flex-wrap gap-2">
            {importedItemIds(phase.outcome.results).length > 0 ? (
              <button
                type="button"
                className={primaryButtonClassName}
                onClick={() => {
                  void addToGame(phase.outcome);
                }}
              >
                Try again
              </button>
            ) : null}
            <button type="button" className={outlineButtonClassName} onClick={startOver}>
              Upload another file
            </button>
          </div>
        </section>
      ) : null}

      <section className={cardClass} aria-labelledby="practice-sets-heading">
        <div>
          <h2 id="practice-sets-heading" className="text-base font-semibold">
            Sets in {config.name}
          </h2>
          <p className="mt-0.5 text-sm text-[var(--admin-on-surface-variant)]">
            Each upload is a set. Learners see live sets as decks in Practice.
          </p>
        </div>
        {notice ? (
          <p
            className="rounded-lg border border-[var(--admin-border)] bg-[var(--admin-surface-low)] px-3 py-2 text-sm text-[var(--admin-on-surface)]"
            role="status"
          >
            {notice}
          </p>
        ) : null}
        {rowError ? (
          <p role="alert" className="flex items-start gap-2 text-sm text-[var(--admin-danger)]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            {rowError}
          </p>
        ) : null}
        {sets.length === 0 ? (
          <p className="rounded-lg border border-dashed border-[var(--admin-border)] px-4 py-6 text-center text-sm text-[var(--admin-on-surface-variant)]">
            No sets yet. Upload the template above and your {config.rowNoun.many} appear here.
          </p>
        ) : (
          <ul className="divide-y divide-[var(--admin-border)]" role="list">
            {sets.map((set) => {
              const busy = rowBusy === set.id;
              return (
                <li
                  key={set.id}
                  className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-[var(--admin-on-surface)]">
                      {set.title}
                    </p>
                    <p className="text-xs text-[var(--admin-on-surface-variant)]">
                      {countLabel(set.questionCount, config.rowNoun)} · Added{" "}
                      {addedOn(set.createdAt)}
                    </p>
                    <p className="text-xs text-[var(--admin-on-surface-variant)]">
                      {setResults(set)}
                    </p>
                  </div>
                  <div className="flex w-full min-w-0 flex-wrap items-center gap-3 sm:w-auto">
                    <select
                      aria-label={`Who plays ${set.title}`}
                      value={set.courseId ?? ""}
                      disabled={busy}
                      onChange={(event) => {
                        void updateSet(set, { courseId: event.target.value || null });
                      }}
                      className="w-full min-w-0 rounded-lg border sm:w-auto sm:max-w-[16rem] border-[var(--admin-border)] bg-[var(--admin-surface-low)] px-2 py-1.5 text-xs text-[var(--admin-on-surface)] focus:border-[var(--admin-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--admin-primary)]/30"
                    >
                      <option value="">All learners</option>
                      {data.courses.map((course) => (
                        <option key={course.id} value={course.id}>
                          Learners in {course.title}
                        </option>
                      ))}
                    </select>
                    <label className="inline-flex items-center gap-2 text-xs font-medium text-[var(--admin-on-surface)]">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={set.live}
                        aria-label={`${set.title} is live`}
                        disabled={busy}
                        onClick={() => {
                          void updateSet(set, { live: !set.live });
                        }}
                        className={`relative h-6 w-11 shrink-0 rounded-full transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--admin-primary)]/40 disabled:opacity-50 ${
                          set.live ? "bg-[var(--admin-primary)]" : "bg-[var(--admin-outline)]"
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className={`absolute left-[2px] top-[2px] h-5 w-5 rounded-full bg-[var(--admin-surface)] transition-transform duration-200 ${
                            set.live ? "translate-x-5" : "translate-x-0"
                          }`}
                        />
                      </button>
                      {set.live ? "Live" : "Off"}
                    </label>
                    <button
                      type="button"
                      aria-label={`Preview ${set.title}`}
                      title="Preview as a learner"
                      disabled={set.questionCount === 0}
                      onClick={() => {
                        setPreviewing(set);
                      }}
                      className="rounded-lg p-2 text-[var(--admin-on-surface-variant)] transition-colors hover:bg-[var(--admin-surface-high)] hover:text-[var(--admin-on-surface)] disabled:opacity-50"
                    >
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Add ${config.rowNoun.many} to ${set.title}`}
                      title={`Add ${config.rowNoun.many}`}
                      disabled={busy || formLocked}
                      onClick={() => {
                        startAdding(set);
                      }}
                      className="rounded-lg p-2 text-[var(--admin-on-surface-variant)] transition-colors hover:bg-[var(--admin-surface-high)] hover:text-[var(--admin-on-surface)] disabled:opacity-50"
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      aria-label={`Delete ${set.title}`}
                      onClick={() => {
                        setDeleteError(null);
                        setDeleting(set);
                      }}
                      className="rounded-lg p-2 text-[var(--admin-on-surface-variant)] transition-colors hover:bg-[var(--admin-danger)]/10 hover:text-[var(--admin-danger)] disabled:opacity-50"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {previewing ? (
        <PracticeSetPreviewDialog
          set={previewing}
          config={config}
          itemTypes={itemTypes}
          onClose={() => {
            setPreviewing(null);
          }}
        />
      ) : null}

      <AdminConfirmDialog
        open={deleting !== null}
        title={deleting ? `Delete “${deleting.title}”?` : "Delete set?"}
        description={
          deleting
            ? `Its ${countLabel(deleting.questionCount, config.rowNoun)} leave ${config.name} and are deleted from the question bank. Any that learners have already answered stay in the question bank. This can't be undone.`
            : ""
        }
        confirmLabel="Delete set"
        busyLabel="Deleting…"
        icon={Trash2}
        tone="danger"
        busy={deleteBusy}
        error={deleteError}
        onConfirm={() => {
          void confirmDelete();
        }}
        onCancel={() => {
          if (!deleteBusy) setDeleting(null);
        }}
      />
    </div>
  );
}
