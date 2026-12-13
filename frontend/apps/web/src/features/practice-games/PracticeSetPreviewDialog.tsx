"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Loader2, X } from "lucide-react";
import type { PracticeSet } from "@atlas/contracts/practice-games/practice-games.schemas";
import { ItemPreviewModal } from "../item-registry/components/item-preview-modal";
import { formatItemRegistryApiError, type ItemTypeDto } from "../item-registry/api";
import { practiceGamesApi, type PracticeSetQuestion } from "./practice-games-api";
import type { PracticeGameConfig } from "./practice-games-config";

type Order = "set" | "hardest";

/** Share of answers that were right, or null before anyone has answered. */
function rightRate(question: PracticeSetQuestion): number | null {
  return question.answers > 0 ? question.correct / question.answers : null;
}

/** Hardest first: lowest share right at the top; questions nobody has answered go last. */
function hardestFirst(questions: PracticeSetQuestion[]): PracticeSetQuestion[] {
  return [...questions].sort((a, b) => {
    const rateA = rightRate(a);
    const rateB = rightRate(b);
    if (rateA === null && rateB === null) return 0;
    if (rateA === null) return 1;
    if (rateB === null) return -1;
    return rateA - rateB || b.answers - a.answers;
  });
}

function resultLabel(question: PracticeSetQuestion): string {
  const rate = rightRate(question);
  if (rate === null) return "No learner has answered this yet";
  return `${String(Math.round(rate * 100))}% of answers right (${String(question.correct)} of ${String(question.answers)})`;
}

const navButtonClass =
  "inline-flex items-center gap-1 rounded-lg border border-[var(--admin-border)] px-2.5 py-1.5 text-xs font-medium text-[var(--admin-on-surface)] transition-colors hover:bg-[var(--admin-surface-high)] disabled:cursor-not-allowed disabled:opacity-40";

/**
 * Studio › Practice games › Preview (owner, 11 Dec 2026): step through a set's
 * questions the way learners get them, with how learners have done on each.
 * Nothing is saved.
 */
export function PracticeSetPreviewDialog({
  set,
  config,
  itemTypes,
  onClose,
}: {
  set: PracticeSet;
  config: PracticeGameConfig;
  itemTypes: ItemTypeDto[];
  onClose: () => void;
}) {
  const [questions, setQuestions] = useState<PracticeSetQuestion[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [order, setOrder] = useState<Order>("set");
  const [index, setIndex] = useState(0);

  useEffect(() => {
    let cancelled = false;
    practiceGamesApi
      .listQuestions(set.id)
      .then((response) => {
        if (!cancelled) setQuestions(response.data.questions);
      })
      .catch((caught: unknown) => {
        if (!cancelled) setError(formatItemRegistryApiError(caught));
      });
    return () => {
      cancelled = true;
    };
  }, [set.id]);

  const ordered = useMemo(
    () => (questions ? (order === "hardest" ? hardestFirst(questions) : questions) : []),
    [questions, order],
  );
  const question = ordered[index];

  if (!questions || !question) {
    return (
      <div className="admin-theme fixed inset-0 z-[75] flex items-center justify-center p-4">
        <button
          type="button"
          aria-label="Close preview"
          tabIndex={-1}
          className="absolute inset-0 bg-[var(--admin-scrim)] backdrop-blur-sm"
          onClick={onClose}
        />
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Preview ${set.title}`}
          className="relative w-full max-w-sm rounded-2xl border border-[var(--admin-border)] bg-[var(--admin-surface)] p-5 shadow-2xl"
        >
          <button
            type="button"
            aria-label="Close preview"
            onClick={onClose}
            className="absolute right-3 top-3 rounded-lg p-1.5 text-[var(--admin-on-surface-variant)] hover:bg-[var(--admin-surface-high)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
          {error ? (
            <p role="alert" className="pr-8 text-sm text-[var(--admin-danger)]">
              {error}
            </p>
          ) : questions ? (
            <p className="pr-8 text-sm text-[var(--admin-on-surface)]">
              “{set.title}” has no {config.rowNoun.many} left to preview.
            </p>
          ) : (
            <p
              className="flex items-center gap-2 text-sm text-[var(--admin-on-surface)]"
              aria-live="polite"
            >
              <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" />
              Loading {config.rowNoun.many}…
            </p>
          )}
        </div>
      </div>
    );
  }

  const typeName =
    itemTypes.find((type) => type.key === question.itemTypeKey)?.name ?? question.itemTypeKey;

  return (
    <ItemPreviewModal
      open
      onClose={onClose}
      itemTypeKey={question.itemTypeKey}
      typeName={typeName}
      stem={question.stem}
      answerKeyText={JSON.stringify(question.answerKeyJson)}
      answerKeyJson={question.answerKeyJson}
      savedOptions={question.options}
      resetKey={question.id}
      title={`Preview “${set.title}”`}
      description={`Try the ${config.rowNoun.many} and check the answers. Nothing is saved.`}
      toolbar={
        <div className="space-y-3 rounded-xl border border-[var(--admin-border)] bg-[var(--admin-surface-low)] px-3 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold text-[var(--admin-on-surface)]" aria-live="polite">
              {config.rowNoun.one.charAt(0).toUpperCase() + config.rowNoun.one.slice(1)} {index + 1}{" "}
              of {ordered.length}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                className={navButtonClass}
                disabled={index === 0}
                onClick={() => {
                  setIndex((current) => Math.max(0, current - 1));
                }}
              >
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Previous
              </button>
              <button
                type="button"
                className={navButtonClass}
                disabled={index >= ordered.length - 1}
                onClick={() => {
                  setIndex((current) => Math.min(ordered.length - 1, current + 1));
                }}
              >
                Next
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-[var(--admin-on-surface-variant)]">
              {resultLabel(question)}
            </p>
            <label className="inline-flex items-center gap-2 text-xs text-[var(--admin-on-surface)]">
              <input
                type="checkbox"
                checked={order === "hardest"}
                onChange={(event) => {
                  setOrder(event.target.checked ? "hardest" : "set");
                  setIndex(0);
                }}
                className="h-4 w-4 accent-[var(--admin-primary)]"
              />
              Hardest first
            </label>
          </div>
        </div>
      }
    />
  );
}
