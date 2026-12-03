"use client";

import { useEffect, useId, useState } from "react";
import { ClientApiError, clientApi } from "../../../lib/client-api";
import { outlineButtonClassName } from "./course-builder-shared";
import { dialogLabelClassName, fieldClassName } from "./create-course-dialog-shared";

/**
 * Copy a lesson to a section of this course or another one (S3.9). The copy
 * is a draft with its own files and quiz; it goes at the end of the section.
 */

type CourseOption = { id: string; title: string; status: string; isTemplate?: boolean };
type SectionOption = { id: string; title: string; contentKind?: string };

export type CopiedLesson = {
  id: string;
  moduleId: string;
  courseId: string;
  title: string;
};

type CopyLessonDialogProps = {
  lessonId: string;
  lessonTitle: string;
  courseId: string;
  moduleId: string;
  onClose: () => void;
  onCopied: (copied: CopiedLesson, destination: { course: string; section: string }) => void;
};

function formatError(error: unknown): string {
  if (error instanceof ClientApiError) return error.message;
  return "Couldn't copy the lesson.";
}

/** Courses whose content can change: drafts and live courses, not ones in review or archived. */
function editable(course: CourseOption): boolean {
  return course.status === "DRAFT" || course.status === "PUBLISHED";
}

export function CopyLessonDialog({
  lessonId,
  lessonTitle,
  courseId,
  moduleId,
  onClose,
  onCopied,
}: CopyLessonDialogProps) {
  const titleId = useId();
  const courseSelectId = useId();
  const sectionSelectId = useId();
  const [courses, setCourses] = useState<CourseOption[] | null>(null);
  const [targetCourseId, setTargetCourseId] = useState(courseId);
  const [sections, setSections] = useState<SectionOption[] | null>(null);
  const [targetModuleId, setTargetModuleId] = useState(moduleId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const run = { cancelled: false };
    void (async () => {
      try {
        const [owned, templates] = await Promise.all([
          clientApi.get<{ data: { items: CourseOption[] } }>(
            "/api/v1/courses?view=studio&limit=100&sort=title_asc",
          ),
          clientApi.get<{ data: { items: CourseOption[] } }>(
            "/api/v1/courses?view=studio&limit=100&sort=title_asc&kind=templates",
          ),
        ]);
        if (run.cancelled) return;
        setCourses([...owned.data.items, ...templates.data.items].filter(editable));
      } catch (loadError) {
        if (!run.cancelled) setError(formatError(loadError));
      }
    })();
    return () => {
      run.cancelled = true;
    };
  }, []);

  useEffect(() => {
    const run = { cancelled: false };
    setSections(null);
    void (async () => {
      try {
        const response = await clientApi.get<{ data: { items: SectionOption[] } }>(
          `/api/v1/courses/${targetCourseId}/modules?view=studio`,
        );
        if (run.cancelled) return;
        const usable = response.data.items.filter((section) => section.contentKind !== "scorm");
        setSections(usable);
        setTargetModuleId((current) =>
          usable.some((section) => section.id === current) ? current : (usable[0]?.id ?? ""),
        );
      } catch (loadError) {
        if (!run.cancelled) {
          setSections([]);
          setError(formatError(loadError));
        }
      }
    })();
    return () => {
      run.cancelled = true;
    };
  }, [targetCourseId]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !busy && !event.defaultPrevented) onClose();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [busy, onClose]);

  async function copy() {
    if (!targetModuleId) return;
    setBusy(true);
    setError(null);
    try {
      const response = await clientApi.post<{ data: CopiedLesson }>(
        `/api/v1/lessons/${lessonId}/duplicate`,
        { targetModuleId },
        "lesson-copy",
      );
      onCopied(response.data, {
        course: courses?.find((course) => course.id === targetCourseId)?.title ?? "",
        section: sections?.find((section) => section.id === targetModuleId)?.title ?? "",
      });
      onClose();
    } catch (copyError) {
      setError(formatError(copyError));
    } finally {
      setBusy(false);
    }
  }

  const courseOptions = courses ?? [];
  const ownCourses = courseOptions.filter((course) => !course.isTemplate);
  const templateCourses = courseOptions.filter((course) => course.isTemplate);
  const knowsCurrent = courseOptions.some((course) => course.id === courseId);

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
        className="relative w-full max-w-md overflow-hidden rounded-[20px] border border-[var(--admin-border)] bg-[var(--admin-surface)] shadow-xl"
      >
        <div className="border-b border-[var(--admin-border)] px-6 py-5">
          <h2 id={titleId} className="text-lg font-semibold text-[var(--admin-on-surface)]">
            Copy lesson
          </h2>
          <p className="mt-1 text-sm text-[var(--admin-on-surface-variant)]">
            A copy of &ldquo;{lessonTitle}&rdquo; goes at the end of the section you choose, as a
            draft with its own files and quiz.
          </p>
        </div>

        <div className="space-y-4 px-6 py-5">
          <div>
            <label htmlFor={courseSelectId} className={dialogLabelClassName}>
              Course
            </label>
            <select
              id={courseSelectId}
              className={fieldClassName}
              value={targetCourseId}
              disabled={busy || courses === null}
              onChange={(event) => {
                setTargetCourseId(event.target.value);
              }}
            >
              {!knowsCurrent ? <option value={courseId}>This course</option> : null}
              <optgroup label="Courses">
                {ownCourses.map((course) => (
                  <option key={course.id} value={course.id}>
                    {course.id === courseId ? `${course.title} (this course)` : course.title}
                  </option>
                ))}
              </optgroup>
              {templateCourses.length > 0 ? (
                <optgroup label="Templates">
                  {templateCourses.map((course) => (
                    <option key={course.id} value={course.id}>
                      {course.id === courseId ? `${course.title} (this template)` : course.title}
                    </option>
                  ))}
                </optgroup>
              ) : null}
            </select>
          </div>

          <div>
            <label htmlFor={sectionSelectId} className={dialogLabelClassName}>
              Section
            </label>
            {sections !== null && sections.length === 0 ? (
              <p className="text-sm text-[var(--admin-on-surface-variant)]">
                This course has no sections for lessons yet. Add one there first.
              </p>
            ) : (
              <select
                id={sectionSelectId}
                className={fieldClassName}
                value={targetModuleId}
                disabled={busy || sections === null}
                onChange={(event) => {
                  setTargetModuleId(event.target.value);
                }}
              >
                {sections === null ? <option value="">Loading sections…</option> : null}
                {(sections ?? []).map((section) => (
                  <option key={section.id} value={section.id}>
                    {section.title}
                  </option>
                ))}
              </select>
            )}
          </div>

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
            type="button"
            className="inline-flex items-center justify-center rounded-lg bg-[var(--admin-primary)] px-4 py-2 text-sm font-semibold text-[var(--admin-on-primary)] transition-opacity hover:opacity-90 disabled:opacity-50"
            disabled={busy || !targetModuleId || sections === null}
            onClick={() => {
              void copy();
            }}
          >
            {busy ? "Copying…" : "Copy lesson"}
          </button>
        </div>
      </div>
    </div>
  );
}
