"use client";

import { useId, useRef, useState } from "react";
import { ExternalLink, FileText, Music, Presentation } from "lucide-react";
import type { LessonPlayerFile } from "@atlas/contracts/lessons/lesson-schemas";
import {
  inlineLessonDangerButtonClassName,
  inlineLessonGhostButtonClassName,
  inlineLessonSecondaryButtonClassName,
} from "./inline-lesson-editor-shared";
import { uploadWorkspaceMeta, type InlineLessonFileType } from "./lesson-type-meta";
import { uploadLessonAssetFile } from "../upload-lesson-asset";
import { ClientApiError, clientApi } from "../../../../lib/client-api";

type LessonUploadWorkspaceProps = {
  lessonType: InlineLessonFileType;
  lessonId: string;
  lessonTitle: string;
  /** The lesson's file as learners get it; null when there is none (or it can't be opened). */
  file: LessonPlayerFile | null;
  editable: boolean;
  /** The file was added, replaced or removed: re-read the lesson. */
  onChanged: () => Promise<void> | void;
};

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof ClientApiError ? error.message : fallback;
}

function FileIcon({ lessonType }: { lessonType: InlineLessonFileType }) {
  const className = "h-5 w-5";
  if (lessonType === "audio") return <Music className={className} aria-hidden="true" />;
  if (lessonType === "slides") return <Presentation className={className} aria-hidden="true" />;
  return <FileText className={className} aria-hidden="true" />;
}

/** Audio and PDF play in the browser; slide decks download. */
function opensInBrowser(file: LessonPlayerFile): boolean {
  const contentType = (file.contentType ?? "").toLowerCase();
  return contentType.startsWith("audio/") || contentType.includes("pdf");
}

/** What the author sees of the file: the player learners get, where the browser can show it. */
function FilePreview({ file, title }: { file: LessonPlayerFile; title: string }) {
  const contentType = (file.contentType ?? "").toLowerCase();
  if (contentType.startsWith("audio/")) {
    return (
      <audio controls preload="metadata" src={file.url} className="w-full" aria-label={title} />
    );
  }
  if (contentType.includes("pdf")) {
    return (
      <iframe
        src={file.url}
        title={title}
        className="h-[28rem] w-full rounded-lg border border-[var(--admin-border)] bg-[var(--admin-surface-low)]"
      />
    );
  }
  return (
    <p className="text-sm text-[var(--admin-on-surface-variant)]">
      Learners download this file and open it in PowerPoint, Keynote or Google Slides.
    </p>
  );
}

/**
 * The file behind an audio, PDF or slides lesson (QA review 1 S1.11). With a
 * file: its name, a preview, Replace file and Remove. Without: a drop zone that
 * says which files fit. Video lessons use a link instead (LessonVideoWorkspace).
 */
export function LessonUploadWorkspace({
  lessonType,
  lessonId,
  lessonTitle,
  file,
  editable,
  onChanged,
}: LessonUploadWorkspaceProps) {
  const titleId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragActive, setDragActive] = useState(false);
  const [uploadingName, setUploadingName] = useState<string | null>(null);
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const meta = uploadWorkspaceMeta(lessonType);
  const busy = uploadingName !== null || removing;

  function openFilePicker() {
    if (!editable || busy) return;
    fileInputRef.current?.click();
  }

  async function handleFileSelected(selected: File) {
    if (!editable || busy) return;
    setUploadingName(selected.name);
    setError(null);
    setConfirmingRemove(false);
    try {
      const assetReferenceId = await uploadLessonAssetFile(lessonId, selected, "lesson.asset");
      await clientApi.put(
        `/api/v1/lessons/${lessonId}`,
        {
          content: {
            primaryAssetReferenceId: assetReferenceId,
            primaryAssetFileName: selected.name,
          },
        },
        "lesson-primary-asset-save",
      );
      await onChanged();
    } catch (uploadError) {
      setError(errorMessage(uploadError, "The file wasn't uploaded. Try again."));
    } finally {
      setUploadingName(null);
    }
  }

  async function removeFile() {
    if (!editable || busy) return;
    setRemoving(true);
    setError(null);
    try {
      await clientApi.put(
        `/api/v1/lessons/${lessonId}`,
        { content: { primaryAssetReferenceId: null, primaryAssetFileName: null } },
        "lesson-primary-asset-remove",
      );
      setConfirmingRemove(false);
      await onChanged();
    } catch (removeError) {
      setError(errorMessage(removeError, "The file wasn't removed. Try again."));
    } finally {
      setRemoving(false);
    }
  }

  return (
    <section
      aria-labelledby={titleId}
      className="rounded-xl border border-[var(--admin-border)] bg-[var(--admin-surface)]"
    >
      <header className="border-b border-[var(--admin-border)] px-5 py-4">
        <h2 id={titleId} className="text-sm font-semibold text-[var(--admin-on-surface)]">
          {meta.panelTitle}
        </h2>
      </header>

      {error ? (
        <p
          role="alert"
          className="border-b border-[var(--admin-danger)]/25 bg-[color-mix(in_srgb,var(--admin-danger)_8%,var(--admin-surface))] px-5 py-2 text-sm text-[var(--admin-danger)]"
        >
          {error}
        </p>
      ) : null}

      <div className="space-y-4 p-5">
        {file ? (
          <>
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-[var(--admin-border)] bg-[var(--admin-surface-low)] p-3">
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--admin-surface)] text-[var(--admin-on-surface-variant)]">
                <FileIcon lessonType={lessonType} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-[var(--admin-on-surface)]">
                  {file.name}
                </p>
                <a
                  href={file.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs text-[var(--admin-on-surface-variant)] hover:text-[var(--admin-on-surface)]"
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  {opensInBrowser(file) ? "Open in a new tab" : "Download"}
                </a>
              </div>
              {editable && !confirmingRemove ? (
                <div className="flex gap-2">
                  <button
                    type="button"
                    className={inlineLessonSecondaryButtonClassName}
                    disabled={busy}
                    onClick={openFilePicker}
                  >
                    {uploadingName ? "Uploading…" : "Replace file"}
                  </button>
                  <button
                    type="button"
                    className={inlineLessonGhostButtonClassName}
                    disabled={busy}
                    onClick={() => {
                      setConfirmingRemove(true);
                    }}
                  >
                    Remove
                  </button>
                </div>
              ) : null}
            </div>

            {confirmingRemove ? (
              <div
                role="group"
                aria-label="Remove the file"
                className="flex flex-wrap items-center gap-3 rounded-lg border border-[var(--admin-danger)]/30 bg-[color-mix(in_srgb,var(--admin-danger)_6%,var(--admin-surface))] p-3"
              >
                <p className="min-w-0 flex-1 text-sm text-[var(--admin-on-surface)]">
                  Remove {file.name}? Learners won&apos;t see a file in this lesson until you upload
                  another.
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    className={inlineLessonDangerButtonClassName}
                    disabled={removing}
                    onClick={() => void removeFile()}
                  >
                    {removing ? "Removing…" : "Remove file"}
                  </button>
                  <button
                    type="button"
                    className={inlineLessonGhostButtonClassName}
                    disabled={removing}
                    onClick={() => {
                      setConfirmingRemove(false);
                    }}
                  >
                    Keep it
                  </button>
                </div>
              </div>
            ) : null}

            <FilePreview file={file} title={lessonTitle} />
          </>
        ) : (
          <button
            type="button"
            className={[
              "flex min-h-[16rem] w-full flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-6 py-12 text-center transition-colors",
              dragActive
                ? "border-[var(--admin-primary)] bg-[color-mix(in_srgb,var(--admin-primary)_8%,var(--admin-surface-low))]"
                : "border-[color-mix(in_srgb,var(--admin-primary)_35%,var(--admin-border))] bg-[color-mix(in_srgb,var(--admin-primary)_5%,var(--admin-surface-low))]",
              editable && !busy ? "cursor-pointer" : "cursor-not-allowed opacity-60",
            ].join(" ")}
            disabled={!editable || busy}
            onClick={openFilePicker}
            onDragEnter={(event) => {
              event.preventDefault();
              if (editable && !busy) setDragActive(true);
            }}
            onDragOver={(event) => {
              event.preventDefault();
            }}
            onDragLeave={(event) => {
              event.preventDefault();
              setDragActive(false);
            }}
            onDrop={(event) => {
              event.preventDefault();
              setDragActive(false);
              const dropped = event.dataTransfer.files[0];
              if (dropped) void handleFileSelected(dropped);
            }}
          >
            <span className="text-sm text-[var(--admin-on-surface-variant)]">
              {uploadingName ? (
                <>Uploading {uploadingName}…</>
              ) : (
                <>
                  Drop a file here or{" "}
                  <span className="font-semibold text-[var(--admin-primary)]">browse files</span>
                </>
              )}
            </span>
            <span className="text-xs text-[var(--admin-on-surface-variant)]">{meta.formats}</span>
          </button>
        )}

        <input
          ref={fileInputRef}
          type="file"
          accept={meta.accept}
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          disabled={!editable || busy}
          onChange={(event) => {
            const selected = event.target.files?.[0];
            if (selected) void handleFileSelected(selected);
            event.target.value = "";
          }}
        />
      </div>
    </section>
  );
}
