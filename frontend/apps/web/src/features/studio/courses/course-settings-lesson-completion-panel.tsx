"use client";

import { useEffect, useMemo, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import type { z } from "zod";
import type { studioCourseDetailSchema } from "@atlas/contracts/courses/course-authoring-schemas";
import {
  LESSON_WATCH_LIMITS,
  mergeLessonCompletionIntoTags,
  readLessonCompletionSettings,
  type CourseLessonCompletionSettings,
} from "@atlas/contracts/lessons/lesson-watch.contract";
import { ClientApiError, clientApi } from "../../../lib/client-api";
import {
  builderFieldLabelClassName,
  builderHelperClassName,
  fieldClassName,
  statusBannerClassName,
} from "./course-builder-shared";
import {
  CourseSettingsCheckboxField,
  CourseSettingsFormFooter,
  CourseSettingsSectionBlock,
} from "./course-settings-shared";

type CourseDetail = z.infer<typeof studioCourseDetailSchema>;

type CourseSettingsLessonCompletionPanelProps = {
  course: CourseDetail;
  editable: boolean;
  onSaved: (course: CourseDetail) => void;
};

const SETTINGS_CARD_CLASSNAME =
  "rounded-xl border border-[var(--admin-border)] bg-[var(--admin-surface)] px-4 py-4 shadow-sm md:px-5 md:py-5";

type FormState = { autoComplete: boolean; watchPercent: string };

function toForm(settings: CourseLessonCompletionSettings): FormState {
  return { autoComplete: settings.autoComplete, watchPercent: String(settings.watchPercent) };
}

function parsePercent(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d{1,3}$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return parsed >= LESSON_WATCH_LIMITS.minPercent && parsed <= LESSON_WATCH_LIMITS.maxPercent
    ? parsed
    : null;
}

/**
 * How video, audio and live-class lessons complete (owner, 9 Dec 2026). On
 * by default at 90%: learners see "Watch 90% to complete" instead of "Mark
 * complete", and the lesson ticks itself. Off, every lesson keeps "Mark
 * complete".
 */
export function CourseSettingsLessonCompletionPanel({
  course,
  editable,
  onSaved,
}: CourseSettingsLessonCompletionPanelProps) {
  const saved = useMemo(() => readLessonCompletionSettings(course.tags), [course.tags]);
  const [form, setForm] = useState<FormState>(() => toForm(saved));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setForm(toForm(saved));
  }, [saved]);

  const saveMutation = useMutation({
    mutationFn: async (next: CourseLessonCompletionSettings) => {
      const response = await clientApi.put<{ data: CourseDetail }>(
        `/api/v1/courses/${course.id}`,
        { tags: mergeLessonCompletionIntoTags(course.tags, next) },
        "course-lesson-completion-update",
      );
      return response.data;
    },
    onMutate: () => {
      setError(null);
    },
    onSuccess: (updated) => {
      onSaved(updated);
    },
    onError: (submitError) => {
      setError(
        submitError instanceof ClientApiError
          ? submitError.message
          : "Couldn't save the lesson completion settings. Try again.",
      );
    },
  });

  const percent = parsePercent(form.watchPercent);
  const percentInvalid = form.autoComplete && percent === null;
  const isDirty =
    form.autoComplete !== saved.autoComplete ||
    (form.autoComplete && percent !== saved.watchPercent);
  const disabled = !editable || saveMutation.isPending;

  function handleSave() {
    if (disabled || !isDirty || percentInvalid) return;
    saveMutation.mutate({
      autoComplete: form.autoComplete,
      watchPercent: percent ?? saved.watchPercent,
    });
  }

  function handleCancel() {
    setForm(toForm(saved));
    setError(null);
  }

  return (
    <div className="min-w-0 w-full">
      {!editable ? (
        <p
          className={`${statusBannerClassName} mb-6 border-[var(--admin-warning)]/30 bg-[var(--admin-warning)]/10 text-[var(--admin-warning)]`}
        >
          Settings can’t be changed while this course is in review or archived.
        </p>
      ) : null}

      {error ? (
        <p
          role="alert"
          className={`${statusBannerClassName} mb-6 border-[var(--admin-danger)]/30 bg-[var(--admin-danger)]/10 text-[var(--admin-danger)]`}
        >
          {error}
        </p>
      ) : null}

      <CourseSettingsSectionBlock
        title="Complete lessons by watching"
        description="Video, audio and live class lessons tick themselves off once the learner has watched enough, counted in seconds actually played. Skipping ahead doesn't count."
      >
        <div className="space-y-4">
          <div className={SETTINGS_CARD_CLASSNAME}>
            <CourseSettingsCheckboxField
              id="lesson-completion-auto"
              label="Complete video, audio and live class lessons automatically"
              description={`Learners see “Watch ${String(percent ?? saved.watchPercent)}% to complete” and a progress bar instead of “Mark complete”, and pick up where they stopped. Off: every lesson keeps “Mark complete”.`}
              checked={form.autoComplete}
              disabled={disabled}
              onChange={(checked) => {
                setForm((current) => ({ ...current, autoComplete: checked }));
              }}
            />
          </div>

          {form.autoComplete ? (
            <div className={`${SETTINGS_CARD_CLASSNAME} space-y-2`}>
              <label htmlFor="lesson-completion-percent" className={builderFieldLabelClassName}>
                How much to watch
              </label>
              <div className="flex max-w-[12rem] overflow-hidden rounded-xl border border-[var(--admin-border)] bg-[var(--admin-surface)] shadow-sm focus-within:border-[var(--admin-primary)] focus-within:ring-2 focus-within:ring-[var(--admin-primary)]/25">
                <input
                  id="lesson-completion-percent"
                  type="number"
                  min={LESSON_WATCH_LIMITS.minPercent}
                  max={LESSON_WATCH_LIMITS.maxPercent}
                  inputMode="numeric"
                  className={`${fieldClassName} min-w-0 flex-1 rounded-none border-0 bg-[var(--admin-surface-low)] shadow-none focus:ring-0`}
                  value={form.watchPercent}
                  disabled={disabled}
                  aria-invalid={percentInvalid}
                  aria-describedby="lesson-completion-percent-help"
                  onChange={(event) => {
                    setForm((current) => ({ ...current, watchPercent: event.target.value }));
                  }}
                />
                <span className="inline-flex shrink-0 items-center border-l border-[var(--admin-border)] bg-[var(--admin-surface-low)] px-4 text-sm font-medium text-[var(--admin-on-surface-variant)]">
                  %
                </span>
              </div>
              <p
                id="lesson-completion-percent-help"
                className={
                  percentInvalid ? "text-sm text-[var(--admin-danger)]" : builderHelperClassName
                }
              >
                {percentInvalid
                  ? `Enter a number from ${String(LESSON_WATCH_LIMITS.minPercent)} to ${String(LESSON_WATCH_LIMITS.maxPercent)}.`
                  : "90% leaves room for end credits. A live class also completes when the learner joins it from the lesson; anyone who missed it watches this much of the recording."}
              </p>
            </div>
          ) : null}

          <p className={builderHelperClassName}>
            Bunny videos and recordings shared as a Zoom, Drive or other link can’t be followed, so
            those lessons keep “Mark complete”. Quizzes and assignments complete when passed or
            marked.
          </p>
        </div>
      </CourseSettingsSectionBlock>

      {editable ? (
        <CourseSettingsFormFooter
          onSave={handleSave}
          onCancel={handleCancel}
          saving={saveMutation.isPending}
          saveDisabled={disabled || !isDirty || percentInvalid}
          cancelDisabled={disabled || !isDirty}
        />
      ) : null}
    </div>
  );
}
