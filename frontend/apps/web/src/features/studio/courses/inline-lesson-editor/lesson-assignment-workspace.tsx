"use client";

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { CalendarClock, ClipboardCheck, FileUp, PenLine } from "lucide-react";
import type { z } from "zod";
import type { studioLessonDetailSchema } from "@atlas/contracts/lessons/lesson-schemas";
import {
  ASSIGNMENT_GUIDANCE_MAX,
  ASSIGNMENT_MAX_MARKS,
  ASSIGNMENT_TEXT_MAX,
  type AssignmentSubmissionType,
  type LessonAssignment,
  type LessonAssignmentResponse,
  type PutLessonAssignmentBody,
} from "@atlas/contracts/lessons/lesson-assignment.schemas";
import { utcToWallTime, wallTimeToUtc } from "@atlas/contracts/lessons/live-class.contract";
import { ClientApiError, clientApi } from "../../../../lib/client-api";
import { useAcademyFormat } from "../../../../lib/format/academy-format-context";
import { inlineLessonPrimaryDarkButtonClassName } from "./inline-lesson-editor-shared";
import { MarkdownToolbar } from "./markdown-toolbar";

type StudioLessonDetail = z.infer<typeof studioLessonDetailSchema>;

type LessonAssignmentWorkspaceProps = {
  lesson: StudioLessonDetail;
  editable: boolean;
  onSaved?: () => void;
};

/** The form as typed. The due date is a day and time in the academy's zone. */
type AssignmentForm = {
  instructions: string;
  submissionType: AssignmentSubmissionType;
  maxMarks: string;
  dueDate: string;
  dueTime: string;
  rubric: string;
  modelAnswer: string;
};

const fieldClassName =
  "w-full rounded-lg border border-[var(--admin-border)] bg-[var(--admin-surface)] px-3 py-2 text-sm text-[var(--admin-on-surface)] placeholder:text-[var(--admin-on-surface-variant)] focus:border-[var(--admin-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--admin-primary)]/30 disabled:cursor-not-allowed disabled:opacity-60";
const labelClassName = "mb-1.5 block text-sm font-medium text-[var(--admin-on-surface)]";
const hintClassName = "mt-1.5 text-xs leading-relaxed text-[var(--admin-on-surface-variant)]";
const optionalClassName = "font-normal text-[var(--admin-on-surface-variant)]";

const SUBMISSION_TYPES: Array<{
  value: AssignmentSubmissionType;
  label: string;
  description: string;
  icon: ReactNode;
}> = [
  {
    value: "text",
    label: "Written answer",
    description: "Learners type their work into a text box.",
    icon: <PenLine className="h-4 w-4" aria-hidden="true" />,
  },
  {
    value: "file",
    label: "File upload",
    description: "Learners upload one file, such as a PDF, spreadsheet or screenshot.",
    icon: <FileUp className="h-4 w-4" aria-hidden="true" />,
  },
];

function formFrom(assignment: LessonAssignment, timeZone: string): AssignmentForm {
  const due = assignment.dueAt ? utcToWallTime(new Date(assignment.dueAt), timeZone) : null;
  return {
    instructions: assignment.instructions,
    submissionType: assignment.setup?.submissionType ?? "text",
    maxMarks: String(assignment.setup?.maxMarks ?? 10),
    dueDate: due?.date ?? "",
    dueTime: due?.time ?? "",
    rubric: assignment.setup?.rubric ?? "",
    modelAnswer: assignment.setup?.modelAnswer ?? "",
  };
}

/** The body to send, or what's wrong with the form. */
function toBody(
  form: AssignmentForm,
  timeZone: string,
): { body: PutLessonAssignmentBody } | { problem: string } {
  if (!form.instructions.trim()) {
    return { problem: "Write the instructions: what learners should do and hand in." };
  }
  const maxMarks = Number(form.maxMarks);
  if (!Number.isInteger(maxMarks) || maxMarks < 1 || maxMarks > ASSIGNMENT_MAX_MARKS) {
    return {
      problem: `Marks must be a whole number from 1 to ${String(ASSIGNMENT_MAX_MARKS)}.`,
    };
  }
  let dueAt: string | null = null;
  if (form.dueDate || form.dueTime) {
    if (!form.dueDate) return { problem: "Choose the due date, or clear the time." };
    const at = wallTimeToUtc(form.dueDate, form.dueTime || "23:59", timeZone);
    if (!at) return { problem: "The due date isn't a real date and time." };
    dueAt = at.toISOString();
  }
  return {
    body: {
      instructions: form.instructions.trim(),
      submissionType: form.submissionType,
      maxMarks,
      dueAt,
      rubric: form.rubric.trim(),
      modelAnswer: form.modelAnswer.trim(),
    },
  };
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof ClientApiError ? error.message : fallback;
}

function Section({
  icon,
  title,
  children,
}: {
  icon: ReactNode;
  title: string;
  children: ReactNode;
}) {
  return (
    <fieldset className="space-y-4 border-t border-[var(--admin-border)] px-5 py-5 first:border-t-0">
      <legend className="sr-only">{title}</legend>
      <p
        aria-hidden="true"
        className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[var(--admin-on-surface-variant)]"
      >
        <span className="text-[var(--admin-primary)]">{icon}</span>
        {title}
      </p>
      {children}
    </fieldset>
  );
}

/**
 * An assignment lesson (QA S1.12, review 1 C25, review 2 H16; decision D10):
 * the instructions, how learners hand in their work (written or a file), the
 * marks, an optional due date, and the rubric and model answer instructors
 * mark against. Work lands in the grading queue; the lesson completes for a
 * learner once their work is marked. Files for learners to download go in the
 * lesson's attachments, beside this form.
 */
export function LessonAssignmentWorkspace({
  lesson,
  editable,
  onSaved,
}: LessonAssignmentWorkspaceProps) {
  const ids = {
    heading: useId(),
    instructions: useId(),
    marks: useId(),
    marksHint: useId(),
    dueDate: useId(),
    dueTime: useId(),
    dueHint: useId(),
    rubric: useId(),
    rubricHint: useId(),
    modelAnswer: useId(),
    modelAnswerHint: useId(),
    typeHint: useId(),
  };
  const academy = useAcademyFormat();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [loaded, setLoaded] = useState<LessonAssignment | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [form, setForm] = useState<AssignmentForm | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const adopt = useCallback(
    (assignment: LessonAssignment) => {
      setLoaded(assignment);
      setForm(formFrom(assignment, academy.timeZone));
    },
    [academy.timeZone],
  );

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const response = await clientApi.get<LessonAssignmentResponse>(
        `/api/v1/lessons/${lesson.id}/assignment`,
      );
      adopt(response.data);
    } catch (err) {
      setLoadError(errorMessage(err, "The assignment couldn't be loaded."));
    }
  }, [adopt, lesson.id]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loadError) {
    return (
      <section className="rounded-xl border border-[var(--admin-border)] bg-[var(--admin-surface)] p-6 text-sm">
        <p role="alert" className="text-[var(--admin-danger)]">
          {loadError}
        </p>
        <button
          type="button"
          className="mt-3 font-semibold text-[var(--admin-primary)]"
          onClick={() => {
            void load();
          }}
        >
          Try again
        </button>
      </section>
    );
  }

  if (!loaded || !form) {
    return (
      <section
        aria-busy="true"
        className="rounded-xl border border-[var(--admin-border)] bg-[var(--admin-surface)] p-6 text-sm text-[var(--admin-on-surface-variant)]"
      >
        Loading the assignment…
      </section>
    );
  }

  const canEdit = editable && loaded.editable;
  const disabled = !canEdit || saving;
  const submissionCount = loaded.setup?.submissionCount ?? 0;
  const typeLocked = submissionCount > 0;
  const currentForm = form;

  function update(patch: Partial<AssignmentForm>) {
    setForm((current) => (current ? { ...current, ...patch } : current));
    setError(null);
    setNotice(null);
  }

  async function save() {
    if (disabled) return;
    const result = toBody(currentForm, academy.timeZone);
    if ("problem" in result) {
      setError(result.problem);
      return;
    }
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const response = await clientApi.put<LessonAssignmentResponse>(
        `/api/v1/lessons/${lesson.id}/assignment`,
        result.body,
        "lesson-assignment-save",
      );
      adopt(response.data);
      setNotice(
        response.data.lessonLive
          ? "Saved. Learners see the changes now."
          : "Saved. Learners see it once the lesson is published.",
      );
      onSaved?.();
    } catch (saveError) {
      setError(errorMessage(saveError, "The assignment couldn't be saved. Try again."));
    } finally {
      setSaving(false);
    }
  }

  const status = !loaded.setup
    ? "Not set up yet. Save it so learners can hand in their work."
    : submissionCount === 0
      ? "No work handed in yet."
      : `${String(submissionCount)} ${submissionCount === 1 ? "learner has" : "learners have"} handed in work. Mark it in the grading queue.`;

  return (
    <section
      aria-labelledby={ids.heading}
      className="@container overflow-hidden rounded-xl border border-[var(--admin-border)] bg-[var(--admin-surface)]"
    >
      <header className="border-b border-[var(--admin-border)] px-5 py-4">
        <h2 id={ids.heading} className="text-sm font-semibold text-[var(--admin-on-surface)]">
          Assignment
        </h2>
        <p className="mt-1 text-sm text-[var(--admin-on-surface-variant)]">{status}</p>
      </header>

      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <Section icon={<PenLine className="h-4 w-4" />} title="The task">
          <div>
            <label htmlFor={ids.instructions} className={labelClassName}>
              Instructions
            </label>
            <div className="overflow-hidden rounded-lg border border-[var(--admin-border)]">
              <MarkdownToolbar
                textareaRef={textareaRef}
                value={form.instructions}
                onChange={(next) => {
                  update({ instructions: next });
                }}
                lessonId={lesson.id}
                variant="article"
                disabled={disabled}
              />
              <textarea
                ref={textareaRef}
                id={ids.instructions}
                rows={8}
                maxLength={ASSIGNMENT_TEXT_MAX}
                className="block min-h-[10rem] w-full resize-y border-none bg-transparent px-3 py-2 text-sm leading-relaxed text-[var(--admin-on-surface)] outline-none placeholder:text-[var(--admin-on-surface-variant)] disabled:cursor-not-allowed disabled:opacity-60"
                placeholder="What should learners do, and what should they hand in? For example: journal five trades from this week with entry, exit, stop and the reason for each."
                value={form.instructions}
                disabled={disabled}
                onChange={(event) => {
                  update({ instructions: event.target.value });
                }}
              />
            </div>
            <p className={hintClassName}>
              Templates or data files for learners go in Attachments, beside this form.
            </p>
          </div>

          <div
            role="radiogroup"
            aria-label="How learners hand in their work"
            aria-describedby={ids.typeHint}
          >
            <p className={labelClassName}>How learners hand in their work</p>
            <div className="grid gap-3 @lg:grid-cols-2">
              {SUBMISSION_TYPES.map((option) => {
                const checked = form.submissionType === option.value;
                return (
                  <label
                    key={option.value}
                    className={[
                      "flex cursor-pointer gap-3 rounded-lg border px-3 py-3 text-sm transition-colors",
                      checked
                        ? "border-[var(--admin-primary)] bg-[color-mix(in_srgb,var(--admin-primary)_6%,var(--admin-surface))]"
                        : "border-[var(--admin-border)]",
                      disabled || typeLocked ? "cursor-not-allowed opacity-70" : "",
                    ].join(" ")}
                  >
                    <input
                      type="radio"
                      name={`${ids.heading}-type`}
                      value={option.value}
                      className="mt-0.5 h-4 w-4 accent-[var(--admin-primary)]"
                      checked={checked}
                      disabled={disabled || typeLocked}
                      onChange={() => {
                        update({ submissionType: option.value });
                      }}
                    />
                    <span>
                      <span className="flex items-center gap-1.5 font-medium text-[var(--admin-on-surface)]">
                        {option.icon}
                        {option.label}
                      </span>
                      <span className="mt-0.5 block text-xs text-[var(--admin-on-surface-variant)]">
                        {option.description}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
            <p id={ids.typeHint} className={hintClassName}>
              {typeLocked
                ? "Learners have already handed in work, so this can't change now."
                : "Each learner hands in once. They can't change it after they submit."}
            </p>
          </div>
        </Section>

        <Section icon={<CalendarClock className="h-4 w-4" />} title="Marks and due date">
          <div className="grid gap-4 @lg:grid-cols-3">
            <div>
              <label htmlFor={ids.marks} className={labelClassName}>
                Marks out of
              </label>
              <input
                id={ids.marks}
                type="number"
                inputMode="numeric"
                min={1}
                max={ASSIGNMENT_MAX_MARKS}
                step={1}
                aria-describedby={ids.marksHint}
                className={fieldClassName}
                value={form.maxMarks}
                disabled={disabled}
                onChange={(event) => {
                  update({ maxMarks: event.target.value });
                }}
              />
              <p id={ids.marksHint} className={hintClassName}>
                Learners see their mark and your feedback once you&apos;ve marked it.
              </p>
            </div>
            <div>
              <label htmlFor={ids.dueDate} className={labelClassName}>
                Due date <span className={optionalClassName}>(optional)</span>
              </label>
              <input
                id={ids.dueDate}
                type="date"
                aria-describedby={ids.dueHint}
                className={fieldClassName}
                value={form.dueDate}
                disabled={disabled}
                onChange={(event) => {
                  update({ dueDate: event.target.value });
                }}
              />
            </div>
            <div>
              <label htmlFor={ids.dueTime} className={labelClassName}>
                Due time <span className={optionalClassName}>(optional)</span>
              </label>
              <input
                id={ids.dueTime}
                type="time"
                aria-describedby={ids.dueHint}
                className={fieldClassName}
                value={form.dueTime}
                disabled={disabled}
                onChange={(event) => {
                  update({ dueTime: event.target.value });
                }}
              />
            </div>
          </div>
          <p id={ids.dueHint} className={hintClassName}>
            In the academy&apos;s time zone ({academy.timeZone.replace(/_/g, " ")}). With no time,
            it&apos;s due at the end of that day. Learners can still hand in late; the lesson shows
            it as late.
          </p>
          {form.dueDate || form.dueTime ? (
            <button
              type="button"
              className="text-xs font-semibold text-[var(--admin-primary)] disabled:opacity-60"
              disabled={disabled}
              onClick={() => {
                update({ dueDate: "", dueTime: "" });
              }}
            >
              Remove the due date
            </button>
          ) : null}
        </Section>

        <Section icon={<ClipboardCheck className="h-4 w-4" />} title="Marking guide">
          <p className="text-sm text-[var(--admin-on-surface-variant)]">
            Shown to whoever marks the work, beside each submission.
          </p>
          <div>
            <label htmlFor={ids.rubric} className={labelClassName}>
              Rubric <span className={optionalClassName}>(optional)</span>
            </label>
            <textarea
              id={ids.rubric}
              rows={4}
              maxLength={ASSIGNMENT_GUIDANCE_MAX}
              aria-describedby={ids.rubricHint}
              className={`${fieldClassName} resize-y`}
              placeholder={
                "For example:\n4 marks: every trade has entry, exit and stop\n3 marks: the reason for each trade is clear\n3 marks: lessons learned"
              }
              value={form.rubric}
              disabled={disabled}
              onChange={(event) => {
                update({ rubric: event.target.value });
              }}
            />
            <p id={ids.rubricHint} className={hintClassName}>
              What earns the marks, so different markers give the same mark. Learners never see it.
            </p>
          </div>
          <div>
            <label htmlFor={ids.modelAnswer} className={labelClassName}>
              Model answer <span className={optionalClassName}>(optional)</span>
            </label>
            <textarea
              id={ids.modelAnswer}
              rows={4}
              maxLength={ASSIGNMENT_GUIDANCE_MAX}
              className={`${fieldClassName} resize-y`}
              aria-describedby={ids.modelAnswerHint}
              placeholder="What a full-marks answer looks like."
              value={form.modelAnswer}
              disabled={disabled}
              onChange={(event) => {
                update({ modelAnswer: event.target.value });
              }}
            />
            <p id={ids.modelAnswerHint} className={hintClassName}>
              {form.submissionType === "text"
                ? "Learners see it with their mark and feedback, once you've marked their work."
                : "Only markers see it."}
            </p>
          </div>
        </Section>

        <div className="flex flex-wrap items-center gap-3 border-t border-[var(--admin-border)] px-5 py-4">
          <button
            type="submit"
            className={inlineLessonPrimaryDarkButtonClassName}
            disabled={disabled}
          >
            {saving ? "Saving…" : "Save assignment"}
          </button>
          {!canEdit ? (
            <p className="text-sm text-[var(--admin-on-surface-variant)]">
              This course is in review or archived, so the assignment can&apos;t change now.
            </p>
          ) : error ? (
            <p role="alert" className="text-sm text-[var(--admin-danger)]">
              {error}
            </p>
          ) : notice ? (
            <p role="status" className="text-sm text-[var(--admin-on-surface-variant)]">
              {notice}
            </p>
          ) : null}
        </div>
      </form>
    </section>
  );
}
