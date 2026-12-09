"use client";

import { useCallback, useEffect, useState } from "react";
import type { z } from "zod";
import { ClientApiError, clientApi } from "../../../../lib/client-api";
import type { studioLessonDetailSchema } from "@atlas/contracts/lessons/lesson-schemas";
import { inlineExpandClassName } from "../admin-form-dropdown-shared";
import { inlineLessonGhostButtonClassName } from "./inline-lesson-editor-shared";
import { InlineLessonEditorHeader } from "./inline-lesson-editor-header";
import { LessonArticleWorkspace } from "./lesson-article-workspace";
import { LessonAttachmentsSidebar } from "./lesson-attachments-sidebar";
import { LessonAssignmentWorkspace } from "./lesson-assignment-workspace";
import { LessonLiveWorkspace } from "./lesson-live-workspace";
import { LessonSectionQuizWorkspace } from "./lesson-section-quiz-workspace";
import { LessonUploadWorkspace } from "./lesson-upload-workspace";
import { LessonVideoWorkspace } from "./lesson-video-workspace";
import { InlineLessonSettingsPanel } from "./inline-lesson-settings-panel";
import { LessonStatusStrip } from "./lesson-status-strip";
import { canEditCourseContent } from "../content-visibility";
import { LessonBody } from "../../../lessons/lesson-body";
import { isInlineLessonFileType, normalizeLessonTypeForEditor } from "./lesson-type-meta";

type StudioLessonDetail = z.infer<typeof studioLessonDetailSchema>;

type InlineLessonEditorProps = {
  courseId: string;
  lessonId: string;
  onDeleted: () => void;
  /** The lesson was published, shown or hidden here: the outline should refresh. */
  onStatusChanged?: () => void;
  /** Changes when the outline publishes, shows or hides content: re-read the lesson's status. */
  visibilityVersion?: number;
};

function formatError(error: unknown): string {
  if (error instanceof ClientApiError) return error.message;
  return "Failed to load lesson.";
}

export function InlineLessonEditor({
  courseId,
  lessonId,
  onDeleted,
  onStatusChanged,
  visibilityVersion = 0,
}: InlineLessonEditorProps) {
  const [lesson, setLesson] = useState<StudioLessonDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<"editor" | "settings">("editor");
  const [showPreview, setShowPreview] = useState(false);

  const loadLesson = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await clientApi.get<{ data: StudioLessonDetail }>(
        `/api/v1/lessons/${lessonId}?view=studio`,
      );
      setLesson(response.data);
    } catch (loadError) {
      setError(formatError(loadError));
      setLesson(null);
    } finally {
      setLoading(false);
    }
  }, [lessonId]);

  /** Re-reads the lesson after a save, without the loading screen, so the preview stays current. */
  const refreshLesson = useCallback(async () => {
    try {
      const response = await clientApi.get<{ data: StudioLessonDetail }>(
        `/api/v1/lessons/${lessonId}?view=studio`,
      );
      setLesson(response.data);
    } catch {
      // The editor keeps what it has; the next open reloads.
    }
  }, [lessonId]);

  useEffect(() => {
    void loadLesson();
    setViewMode("editor");
  }, [loadLesson, lessonId]);

  // Publishing or hiding this lesson's section from the outline changes what
  // its status line should say.
  useEffect(() => {
    if (visibilityVersion > 0) void refreshLesson();
  }, [refreshLesson, visibilityVersion]);

  if (loading) {
    return (
      <div className="flex flex-1 items-center justify-center p-8">
        <p className="text-sm text-[var(--admin-on-surface-variant)]">Loading lesson…</p>
      </div>
    );
  }

  if (!lesson) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
        <p role="alert" className="text-sm text-[var(--admin-danger)]">
          {error ?? "Lesson not found."}
        </p>
        <button
          type="button"
          className="text-sm font-semibold text-[var(--admin-primary)]"
          onClick={() => {
            void loadLesson();
          }}
        >
          Retry
        </button>
      </div>
    );
  }

  const editorType = normalizeLessonTypeForEditor(lesson.lessonType);
  // Edit rights follow the course, not the lesson: a published lesson in a
  // draft or live course can be edited (QA review 2 C2; S1.6).
  const editable = canEditCourseContent(lesson.courseStatus);
  const showAttachments = editorType !== "section_quiz";
  const playerFile = lesson.playerContent?.kind === "file" ? lesson.playerContent.file : null;

  return (
    <div className={`flex min-h-0 flex-1 flex-col overflow-hidden ${inlineExpandClassName}`}>
      {viewMode === "editor" ? (
        <InlineLessonEditorHeader
          courseId={courseId}
          lessonId={lesson.id}
          title={lesson.title}
          lessonType={lesson.lessonType}
          editable={editable}
          showPreview
          onDeleted={onDeleted}
          onOpenSettings={() => {
            setViewMode("settings");
          }}
          onOpenPreview={() => {
            setShowPreview(true);
          }}
        />
      ) : null}

      {viewMode === "editor" ? (
        <LessonStatusStrip
          lessonId={lesson.id}
          status={lesson.status}
          moduleStatus={lesson.moduleStatus}
          courseStatus={lesson.courseStatus}
          onChanged={(status) => {
            setLesson((current) => (current ? { ...current, status } : current));
            onStatusChanged?.();
          }}
        />
      ) : null}

      {showPreview ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Lesson preview"
        >
          <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-xl border border-[var(--admin-border)] bg-[var(--admin-surface)] p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between gap-3">
              <h2 className="text-lg font-semibold text-[var(--admin-on-surface)]">
                Lesson preview
              </h2>
              <button
                type="button"
                className={inlineLessonGhostButtonClassName}
                onClick={() => {
                  setShowPreview(false);
                }}
              >
                Close
              </button>
            </div>
            <article className="mx-auto max-w-2xl space-y-4">
              <header className="space-y-2 border-b border-[var(--admin-border)] pb-4">
                <h3 className="text-xl font-semibold text-[var(--admin-on-surface)]">
                  {lesson.title}
                </h3>
                {lesson.description ? (
                  <p className="text-sm text-[var(--admin-on-surface-variant)]">
                    {lesson.description}
                  </p>
                ) : null}
              </header>
              <LessonBody
                title={lesson.title}
                content={lesson.playerContent}
                videoProvider={lesson.videoProvider}
                videoUrl={lesson.videoUrl}
                preview
              />
            </article>
          </div>
        </div>
      ) : null}

      {viewMode === "settings" ? (
        <InlineLessonSettingsPanel
          lesson={lesson}
          editable={editable}
          onBack={() => {
            setViewMode("editor");
          }}
          onSaved={(savedLesson) => {
            setLesson(savedLesson);
          }}
        />
      ) : (
        <>
          {error ? (
            <p
              role="alert"
              className="border-b border-[var(--admin-danger)]/25 bg-[color-mix(in_srgb,var(--admin-danger)_8%,var(--admin-surface))] px-4 py-2.5 text-sm text-[var(--admin-danger)] md:px-6"
            >
              {error}
            </p>
          ) : null}

          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-4 md:p-6">
            <div
              className={[
                "mx-auto grid w-full max-w-6xl flex-1 gap-4",
                showAttachments ? "lg:grid-cols-[minmax(0,1fr)_280px]" : "",
              ].join(" ")}
            >
              <div className="min-w-0">
                {editorType === "video" ? (
                  <LessonVideoWorkspace
                    key={lesson.id}
                    lessonId={lesson.id}
                    lessonTitle={lesson.title}
                    videoProvider={lesson.videoProvider ?? null}
                    videoUrl={lesson.videoUrl ?? null}
                    editable={editable}
                    onSaved={refreshLesson}
                  />
                ) : null}
                {isInlineLessonFileType(editorType) ? (
                  <LessonUploadWorkspace
                    key={lesson.id}
                    lessonType={editorType}
                    lessonId={lesson.id}
                    lessonTitle={lesson.title}
                    file={playerFile}
                    editable={editable}
                    onChanged={refreshLesson}
                  />
                ) : null}

                {editorType === "live" ? (
                  <LessonLiveWorkspace
                    lesson={lesson}
                    editable={editable}
                    onSaved={() => {
                      // No loading screen, so the "Saved" note stays on screen.
                      void refreshLesson();
                    }}
                  />
                ) : null}
                {editorType === "article" ? (
                  <LessonArticleWorkspace
                    lesson={lesson}
                    editable={editable}
                    onSaved={() => {
                      void refreshLesson();
                    }}
                  />
                ) : null}
                {editorType === "section_quiz" ? (
                  <LessonSectionQuizWorkspace lesson={lesson} editable={editable} />
                ) : null}
                {editorType === "assignment" ? (
                  <LessonAssignmentWorkspace
                    lesson={lesson}
                    editable={editable}
                    onSaved={() => {
                      void refreshLesson();
                    }}
                  />
                ) : null}

                {editorType === "unsupported" ? (
                  <section className="rounded-xl border border-[var(--admin-border)] bg-[var(--admin-surface)] p-8 text-center">
                    <p className="text-sm text-[var(--admin-on-surface-variant)]">
                      This lesson type does not have an inline editor yet. Open the full lesson
                      editor to continue.
                    </p>
                  </section>
                ) : null}
              </div>

              {showAttachments ? (
                <LessonAttachmentsSidebar lessonId={lesson.id} editable={editable} />
              ) : null}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
