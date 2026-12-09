"use client";

import { useCallback, useEffect, useId, useState } from "react";
import { AlertCircle, Loader2, X } from "lucide-react";
import {
  outlineButtonClassName,
  primaryButtonClassName,
} from "../../../app/admin/branding/_components/branding-admin-shared";
import {
  formatItemRegistryApiError,
  itemRegistryApi,
  type ItemDto,
  type ItemTypeDto,
} from "../api";
import { importedItemIds, loadImportedItems } from "./imported-items";
import { ItemImportWizard } from "./item-import-wizard";
import type { ImportOutcome } from "./run-import";

type Phase =
  | { kind: "wizard" }
  | { kind: "adding"; outcome: ImportOutcome }
  | { kind: "failed"; outcome: ImportOutcome; message: string };

/**
 * "Upload questions" in the course editor's quiz (owner, 9 Dec): the question
 * bank's Excel import, in a dialog. Every row is checked before anything is
 * added; the questions are saved to the bank (as drafts, like any import)
 * and handed to the quiz, which adds them for the next Save.
 */
export function QuestionUploadDialog({
  open,
  onCancel,
  onAdd,
}: {
  open: boolean;
  onCancel: () => void;
  /** The uploaded questions, in file order, and the file they came from. */
  onAdd: (items: ItemDto[], fileName: string) => void;
}) {
  const titleId = useId();
  const [itemTypes, setItemTypes] = useState<ItemTypeDto[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: "wizard" });
  const [wizardBusy, setWizardBusy] = useState(false);
  // A new wizard (empty, back to step 1) each time the dialog opens.
  const [session, setSession] = useState(0);

  useEffect(() => {
    if (!open) return;
    setPhase({ kind: "wizard" });
    setWizardBusy(false);
    setSession((current) => current + 1);
    if (itemTypes) return;
    setLoadError(null);
    void itemRegistryApi
      .listItemTypes()
      .then((response) => {
        setItemTypes(response.data);
      })
      .catch((err: unknown) => {
        setLoadError(formatItemRegistryApiError(err));
      });
    // Reset only when the dialog opens.
  }, [open]);

  const busy = wizardBusy || phase.kind === "adding";

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy) onCancel();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, busy, onCancel]);

  const addToQuiz = useCallback(
    async (outcome: ImportOutcome) => {
      setPhase({ kind: "adding", outcome });
      try {
        const items = await loadImportedItems(outcome.batch.id, importedItemIds(outcome.results), {
          listBatch: (batchId, cursor) =>
            itemRegistryApi.listItems({
              importBatchId: batchId,
              limit: 100,
              ...(cursor ? { cursor } : {}),
            }),
          getOne: async (itemId) => (await itemRegistryApi.getItem(itemId)).data,
        });
        onAdd(items, outcome.batch.fileName);
      } catch (err) {
        setPhase({
          kind: "failed",
          outcome,
          message: `${formatItemRegistryApiError(err)} The questions are saved in the question bank; try adding them again.`,
        });
      }
    },
    [onAdd],
  );

  const onBusyChange = useCallback((next: boolean) => {
    setWizardBusy(next);
  }, []);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
      <button
        type="button"
        aria-label="Close"
        className="absolute inset-0 bg-[var(--admin-scrim)]"
        disabled={busy}
        onClick={() => {
          if (!busy) onCancel();
        }}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative z-10 flex max-h-[min(52rem,calc(100dvh-2rem))] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-[var(--admin-border)] bg-[var(--admin-surface)] shadow-xl"
      >
        <header className="flex items-start justify-between gap-3 border-b border-[var(--admin-border)] px-5 py-4">
          <div>
            <h2 id={titleId} className="text-lg font-bold text-[var(--admin-on-surface)]">
              Upload questions
            </h2>
            <p className="mt-0.5 max-w-2xl text-xs text-[var(--admin-on-surface-variant)]">
              Add many questions of one type at once from an Excel template. You check every row
              before anything is added. They&apos;re saved to the question bank too, so you can use
              them again.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close"
            disabled={busy}
            onClick={onCancel}
            className="rounded-lg p-1.5 text-[var(--admin-on-surface-variant)] hover:bg-[var(--admin-surface-high)] disabled:opacity-40"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto bg-[var(--admin-bg)] px-5 py-5">
          {loadError ? (
            <p role="alert" className="flex items-start gap-2 text-sm text-[var(--admin-danger)]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              {loadError}
            </p>
          ) : !itemTypes ? (
            <p className="flex items-center gap-2 text-sm text-[var(--admin-on-surface-variant)]">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              Loading question types…
            </p>
          ) : phase.kind === "wizard" ? (
            <ItemImportWizard
              key={session}
              itemTypes={itemTypes}
              // Most quiz questions are single-answer multiple choice.
              initialType="mcq_single"
              onImported={(outcome) => {
                void addToQuiz(outcome);
              }}
              onBusyChange={onBusyChange}
            />
          ) : phase.kind === "adding" ? (
            <p
              className="flex items-center gap-2 text-sm text-[var(--admin-on-surface)]"
              aria-live="polite"
            >
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              Adding the questions to this quiz…
            </p>
          ) : (
            <div className="space-y-4">
              <p role="alert" className="flex items-start gap-2 text-sm text-[var(--admin-danger)]">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                {phase.message}
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className={`${primaryButtonClassName} px-4 py-2`}
                  onClick={() => {
                    void addToQuiz(phase.outcome);
                  }}
                >
                  Try again
                </button>
                <button
                  type="button"
                  className={`${outlineButtonClassName} px-4 py-2`}
                  onClick={onCancel}
                >
                  Close
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
