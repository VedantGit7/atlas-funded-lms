"use client";

import { useEffect, useState } from "react";
import { Bookmark, BookmarkCheck } from "lucide-react";
import type { LessonBookmarkState } from "@atlas/contracts/bookmarks/bookmarks.schemas";
import { clientApi } from "../../lib/client-api";

/**
 * Save a lesson to come back to (competitor plan #9). Saved lessons are listed
 * on the Saved page, where the learner can add a note to each.
 */
export function SaveLessonButton({ lessonId }: { lessonId: string }) {
  const [saved, setSaved] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void clientApi
      .get<{ data: LessonBookmarkState }>(
        `/api/v1/lessons/${encodeURIComponent(lessonId)}/bookmark`,
      )
      .then((response) => {
        if (!cancelled) setSaved(response.data.saved);
      })
      .catch(() => {
        if (!cancelled) setSaved(null);
      });
    return () => {
      cancelled = true;
    };
  }, [lessonId]);

  async function toggle() {
    if (saved === null) return;
    setBusy(true);
    try {
      const path = `/api/v1/lessons/${encodeURIComponent(lessonId)}/bookmark`;
      const response = saved
        ? await clientApi.delete<{ data: LessonBookmarkState }>(
            path,
            `bookmark-remove-${lessonId}`,
            undefined,
            { successMessage: "Removed from Saved" },
          )
        : await clientApi.put<{ data: LessonBookmarkState }>(
            path,
            {},
            `bookmark-save-${lessonId}`,
            {
              successMessage: "Saved. Find it under Saved.",
            },
          );
      setSaved(response.data.saved);
    } catch {
      // The client shows the error; the button keeps its last known state.
    } finally {
      setBusy(false);
    }
  }

  // Hidden until the state is known, so it never flips after the page opens.
  if (saved === null) return null;

  const Icon = saved ? BookmarkCheck : Bookmark;
  return (
    <button
      type="button"
      aria-pressed={saved}
      disabled={busy}
      onClick={() => void toggle()}
      className="inline-flex items-center gap-2 rounded-xl border border-border bg-background px-3 py-1.5 text-sm font-medium text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 disabled:opacity-60"
    >
      <Icon
        className={saved ? "h-4 w-4 fill-primary text-primary" : "h-4 w-4"}
        aria-hidden="true"
      />
      {saved ? "Saved" : "Save"}
    </button>
  );
}
