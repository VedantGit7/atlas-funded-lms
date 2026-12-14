"use client";

import { useEffect, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import type { z } from "zod";
import { ClientApiError, clientApi } from "../../../lib/client-api";
import type { studioCourseDetailSchema } from "@atlas/contracts/courses/course-authoring-schemas";
import { statusBannerClassName } from "./course-builder-shared";
import { courseCommentsEnabled, mergeCourseCommentsIntoTags } from "./course-comments-settings";
import { CourseSettingsCheckboxField, CourseSettingsFormFooter } from "./course-settings-shared";

type CourseDetail = z.infer<typeof studioCourseDetailSchema>;

type CourseSettingsCommentsPanelProps = {
  course: CourseDetail;
  editable: boolean;
  onSaved: (course: CourseDetail) => void;
};

function formatError(error: unknown): string {
  if (error instanceof ClientApiError) return error.message;
  return "Failed to save the comments setting.";
}

export function CourseSettingsCommentsPanel({
  course,
  editable,
  onSaved,
}: CourseSettingsCommentsPanelProps) {
  const saved = courseCommentsEnabled(course);
  const [enabled, setEnabled] = useState(saved);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setEnabled(saved);
  }, [saved]);

  const saveMutation = useMutation({
    mutationFn: async (next: boolean) => {
      const response = await clientApi.put<{ data: CourseDetail }>(
        `/api/v1/courses/${course.id}`,
        { tags: mergeCourseCommentsIntoTags(course.tags, next) },
        "course-comments-update",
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
      setError(formatError(submitError));
    },
  });

  const disabled = !editable || saveMutation.isPending;
  const isDirty = enabled !== saved;

  function handleCancel() {
    setEnabled(saved);
    setError(null);
  }

  function handleSave() {
    if (disabled || !isDirty) return;
    saveMutation.mutate(enabled);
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

      <div className="rounded-xl border border-[var(--admin-border)] bg-[var(--admin-surface)] px-4 py-4 shadow-sm md:px-5 md:py-5">
        <CourseSettingsCheckboxField
          id="comments-enabled"
          label="Allow comments"
          description="Learners can comment on this course’s lessons. When off, comments are hidden, not deleted. To turn them off for one lesson, use that lesson’s settings."
          checked={enabled}
          disabled={disabled}
          onChange={setEnabled}
        />
      </div>

      {editable ? (
        <CourseSettingsFormFooter
          onSave={handleSave}
          onCancel={handleCancel}
          saving={saveMutation.isPending}
          saveDisabled={disabled || !isDirty}
          cancelDisabled={disabled || !isDirty}
        />
      ) : null}
    </div>
  );
}
