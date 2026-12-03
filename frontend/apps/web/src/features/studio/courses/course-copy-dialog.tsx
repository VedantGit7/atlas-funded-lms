"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { Check, Minus, X } from "lucide-react";
import {
  COURSE_COPY_INCLUDES,
  COURSE_COPY_LEAVES,
  copyTitle,
} from "@atlas/contracts/courses/course-copy.contract";
import { ClientApiError, clientApi } from "../../../lib/client-api";
import { toast } from "../../../lib/feedback/toast";
import { outlineButtonClassName, primaryButtonClassName } from "./course-builder-shared";
import { dialogLabelClassName, fieldClassName } from "./create-course-dialog-shared";

/**
 * Duplicate a course, save it as a template, or duplicate a template (S3.9).
 * The copy opens straight away so the author can carry on with it.
 */

export type CourseCopyMode = "duplicate" | "save_template" | "duplicate_template";

type CourseCopyDialogProps = {
  course: { id: string; title: string };
  mode: CourseCopyMode;
  onClose: () => void;
};

const COPY = {
  duplicate: {
    heading: "Duplicate course",
    intro: "The copy is a new unpublished course that you can change freely.",
    nameLabel: "Name of the copy",
    action: "Duplicate course",
    busy: "Duplicating…",
    done: "Course duplicated.",
  },
  save_template: {
    heading: "Save as template",
    intro:
      "Templates are never shown to learners. Anyone who creates courses can start one from it, and each course gets its own copy.",
    nameLabel: "Template name",
    action: "Save template",
    busy: "Saving…",
    done: "Template saved. Find it under Courses › Templates.",
  },
  duplicate_template: {
    heading: "Duplicate template",
    intro: "The copy is a new template that you can change freely.",
    nameLabel: "Name of the copy",
    action: "Duplicate template",
    busy: "Duplicating…",
    done: "Template duplicated.",
  },
} as const;

function formatError(error: unknown): string {
  if (error instanceof ClientApiError) return error.message;
  return "Couldn't make the copy.";
}

export function CourseCopyDialog({ course, mode, onClose }: CourseCopyDialogProps) {
  const router = useRouter();
  const titleId = useId();
  const nameId = useId();
  const nameRef = useRef<HTMLInputElement>(null);
  const text = COPY[mode];
  const [name, setName] = useState(
    mode === "save_template" ? `${course.title} template` : copyTitle(course.title),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    nameRef.current?.select();
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy && !event.defaultPrevented) onClose();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [busy, onClose]);

  async function submit() {
    const title = name.trim();
    if (!title) return;
    setBusy(true);
    setError(null);
    try {
      const response = await clientApi.post<{ data: { id: string } }>(
        `/api/v1/courses/${course.id}/duplicate`,
        { title, ...(mode === "duplicate" ? {} : { asTemplate: true }) },
        "course-duplicate",
      );
      toast.success(text.done);
      router.push(`/studio/courses/${response.data.id}/editor`);
      router.refresh();
    } catch (submitError) {
      setError(formatError(submitError));
      setBusy(false);
    }
  }

  return (
    <div className="admin-theme fixed inset-0 z-[80] flex items-center justify-center p-4">
      <button
        type="button"
        aria-label="Close"
        tabIndex={-1}
        className="absolute inset-0 bg-[var(--admin-scrim)] backdrop-blur-sm"
        onClick={() => {
          if (!busy) onClose();
        }}
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative w-full max-w-lg overflow-hidden rounded-[20px] border border-[var(--admin-border)] bg-[var(--admin-surface)] shadow-xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-[var(--admin-border)] px-6 py-5">
          <div>
            <h2 id={titleId} className="text-lg font-semibold text-[var(--admin-on-surface)]">
              {text.heading}
            </h2>
            <p className="mt-1 text-sm text-[var(--admin-on-surface-variant)]">{text.intro}</p>
          </div>
          <button
            type="button"
            aria-label="Close"
            disabled={busy}
            onClick={onClose}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--admin-on-surface-variant)] transition-colors hover:bg-[var(--admin-surface-high)] hover:text-[var(--admin-on-surface)] disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <div className="space-y-5 px-6 py-5">
            <div>
              <label htmlFor={nameId} className={dialogLabelClassName}>
                {text.nameLabel}
              </label>
              <input
                id={nameId}
                ref={nameRef}
                type="text"
                value={name}
                maxLength={200}
                required
                disabled={busy}
                onChange={(event) => {
                  setName(event.target.value);
                }}
                className={fieldClassName}
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.08em] text-[var(--admin-on-surface-variant)]">
                  Comes with it
                </p>
                <ul className="mt-2 space-y-2">
                  {COURSE_COPY_INCLUDES.map((item) => (
                    <li
                      key={item}
                      className="flex gap-2 text-sm leading-snug text-[var(--admin-on-surface)]"
                    >
                      <Check
                        className="mt-0.5 h-4 w-4 shrink-0 text-[var(--admin-success)]"
                        aria-hidden="true"
                      />
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.08em] text-[var(--admin-on-surface-variant)]">
                  Stays behind
                </p>
                <ul className="mt-2 space-y-2">
                  {COURSE_COPY_LEAVES.map((item) => (
                    <li
                      key={item}
                      className="flex gap-2 text-sm leading-snug text-[var(--admin-on-surface-variant)]"
                    >
                      <Minus className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <p className="text-sm text-[var(--admin-on-surface-variant)]">
              Sections and lessons start as drafts. Live classes keep their dates, so change them in
              each class.
            </p>

            {error ? (
              <p role="alert" className="text-sm text-[var(--admin-danger)]">
                {error}
              </p>
            ) : null}
          </div>

          <div className="flex justify-end gap-2 border-t border-[var(--admin-border)] px-6 py-4">
            <button
              type="button"
              className={outlineButtonClassName}
              disabled={busy}
              onClick={onClose}
            >
              Cancel
            </button>
            <button
              type="submit"
              className={primaryButtonClassName}
              disabled={busy || name.trim().length === 0}
            >
              {busy ? text.busy : text.action}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
