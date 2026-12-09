"use client";

import { useId, useState } from "react";
import { ExternalLink } from "lucide-react";
import {
  LessonVideoEmbed,
  canEmbedLessonVideo,
  inferVideoProviderFromUrl,
} from "../../../lessons/lesson-video-embed";
import {
  inlineLessonGhostButtonClassName,
  inlineLessonPrimaryDarkButtonClassName,
  inlineLessonSecondaryButtonClassName,
} from "./inline-lesson-editor-shared";
import { ClientApiError, clientApi } from "../../../../lib/client-api";

type LessonVideoWorkspaceProps = {
  lessonId: string;
  lessonTitle: string;
  videoProvider: string | null;
  videoUrl: string | null;
  editable: boolean;
  /** The link was saved: re-read the lesson. */
  onSaved: () => Promise<void> | void;
};

const fieldClassName =
  "min-w-0 flex-1 rounded-lg border border-[var(--admin-border)] bg-[var(--admin-surface-low)] px-4 py-2.5 text-sm text-[var(--admin-on-surface)] outline-none placeholder:text-[var(--admin-on-surface-variant)] focus:border-[var(--admin-primary)] focus:ring-2 focus:ring-[var(--admin-primary)]/30 disabled:opacity-60";

/** What's wrong with a pasted link, in words the author can act on; null when it plays. */
function linkProblem(url: string): string | null {
  const trimmed = url.trim();
  if (!trimmed) return "Paste the video's link first.";
  const provider = inferVideoProviderFromUrl(trimmed);
  if (!provider) {
    return "That isn't a YouTube or Vimeo link. Copy the link from the video's Share button.";
  }
  if (!canEmbedLessonVideo(provider, trimmed)) {
    return "That link doesn't point to a single video. Open the video itself and copy its link.";
  }
  return null;
}

/**
 * A video lesson plays a YouTube (or Vimeo) video (D6: YouTube at launch;
 * QA review 1 H2): the link field and its Save button sit together, the
 * preview sits under them, and a saved video shows with "Change link".
 */
export function LessonVideoWorkspace({
  lessonId,
  lessonTitle,
  videoProvider,
  videoUrl,
  editable,
  onSaved,
}: LessonVideoWorkspaceProps) {
  const fieldId = useId();
  const helpId = useId();
  const errorId = useId();
  const savedUrl = videoUrl?.trim() ?? "";
  const hasSavedVideo = Boolean(
    videoProvider && savedUrl && canEmbedLessonVideo(videoProvider, savedUrl),
  );
  const [editing, setEditing] = useState(!hasSavedVideo);
  const [draft, setDraft] = useState(savedUrl);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const draftTrimmed = draft.trim();
  const draftProvider = draftTrimmed ? inferVideoProviderFromUrl(draftTrimmed) : null;
  const draftPlays = Boolean(draftProvider && canEmbedLessonVideo(draftProvider, draftTrimmed));

  async function save() {
    if (!editable || saving) return;
    const problem = linkProblem(draft);
    if (problem || !draftProvider) {
      setError(problem);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await clientApi.put(
        `/api/v1/lessons/${lessonId}`,
        { videoProvider: draftProvider, videoUrl: draftTrimmed },
        "lesson-video-link-save",
      );
      await onSaved();
      setEditing(false);
    } catch (saveError) {
      setError(
        saveError instanceof ClientApiError
          ? saveError.message
          : "The link wasn't saved. Try again.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <section
      aria-labelledby={`${fieldId}-title`}
      className="@container rounded-xl border border-[var(--admin-border)] bg-[var(--admin-surface)]"
    >
      <header className="border-b border-[var(--admin-border)] px-5 py-4">
        <h2
          id={`${fieldId}-title`}
          className="text-sm font-semibold text-[var(--admin-on-surface)]"
        >
          Video
        </h2>
      </header>

      <div className="space-y-4 p-5">
        {editing ? (
          <form
            className="space-y-2"
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
            noValidate
          >
            <label
              htmlFor={fieldId}
              className="block text-sm font-medium text-[var(--admin-on-surface)]"
            >
              YouTube link
            </label>
            <div className="flex flex-col gap-2 @md:flex-row">
              <input
                id={fieldId}
                type="url"
                inputMode="url"
                autoComplete="off"
                spellCheck={false}
                className={fieldClassName}
                placeholder="https://youtu.be/…"
                value={draft}
                disabled={!editable || saving}
                aria-describedby={error ? `${helpId} ${errorId}` : helpId}
                aria-invalid={error ? true : undefined}
                onChange={(event) => {
                  setDraft(event.target.value);
                  setError(null);
                }}
              />
              <div className="flex gap-2">
                <button
                  type="submit"
                  className={inlineLessonPrimaryDarkButtonClassName}
                  disabled={!editable || saving || !draftTrimmed}
                >
                  {saving ? "Saving…" : "Save link"}
                </button>
                {hasSavedVideo ? (
                  <button
                    type="button"
                    className={inlineLessonGhostButtonClassName}
                    disabled={saving}
                    onClick={() => {
                      setDraft(savedUrl);
                      setError(null);
                      setEditing(false);
                    }}
                  >
                    Cancel
                  </button>
                ) : null}
              </div>
            </div>
            {error ? (
              <p id={errorId} role="alert" className="text-sm text-[var(--admin-danger)]">
                {error}
              </p>
            ) : null}
            <p id={helpId} className="text-xs leading-5 text-[var(--admin-on-surface-variant)]">
              Copy the link from the video&apos;s Share button on YouTube. Set the video to{" "}
              <strong className="font-semibold">Unlisted</strong> so it doesn&apos;t appear in
              YouTube search; it still plays here. Anyone who has the link can watch it, so
              don&apos;t share it outside the course. Vimeo links work too.
            </p>
          </form>
        ) : null}

        {editing && draftPlays && draftProvider ? (
          <div className="space-y-2">
            <p className="text-xs font-medium text-[var(--admin-on-surface-variant)]">
              Preview{draftTrimmed === savedUrl ? "" : " (not saved yet)"}
            </p>
            <LessonVideoEmbed
              provider={draftProvider}
              url={draftTrimmed}
              title={lessonTitle}
              className="aspect-video w-full rounded-lg border border-[var(--admin-border)] bg-[var(--admin-surface-low)]"
            />
          </div>
        ) : null}

        {!editing && hasSavedVideo && videoProvider ? (
          <div className="space-y-3">
            <LessonVideoEmbed
              provider={videoProvider}
              url={savedUrl}
              title={lessonTitle}
              className="aspect-video w-full rounded-lg border border-[var(--admin-border)] bg-[var(--admin-surface-low)]"
            />
            <div className="flex flex-wrap items-center gap-3">
              <a
                href={savedUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-w-0 max-w-full items-center gap-1.5 text-sm text-[var(--admin-on-surface-variant)] hover:text-[var(--admin-on-surface)]"
              >
                <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{savedUrl}</span>
              </a>
              {editable ? (
                <button
                  type="button"
                  className={`${inlineLessonSecondaryButtonClassName} ml-auto`}
                  onClick={() => {
                    setDraft(savedUrl);
                    setEditing(true);
                  }}
                >
                  Change link
                </button>
              ) : null}
            </div>
          </div>
        ) : null}

        {!editing && !hasSavedVideo ? (
          <p className="text-sm text-[var(--admin-on-surface-variant)]">No video yet.</p>
        ) : null}
      </div>
    </section>
  );
}
