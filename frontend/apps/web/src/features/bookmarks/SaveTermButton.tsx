"use client";

import { useEffect, useState } from "react";
import { Bookmark, BookmarkCheck } from "lucide-react";
import type { GlossaryBookmarkResponse } from "@atlas/contracts/bookmarks/bookmarks.schemas";
import { clientApi } from "../../lib/client-api";

/**
 * Save a glossary term (competitor plan #9). Signed-in learners find saved
 * terms on the Saved page with their saved lessons; visitors don't see it.
 */
export function SaveTermButton({ slug }: { slug: string }) {
  const [saved, setSaved] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const path = `/api/v1/me/saved-terms/${encodeURIComponent(slug)}`;

  useEffect(() => {
    let cancelled = false;
    void clientApi
      .get<GlossaryBookmarkResponse>(path)
      .then((response) => {
        if (!cancelled) setSaved(response.data.saved);
      })
      .catch(() => {
        // Signed out, or not a member here: no button.
        if (!cancelled) setSaved(null);
      });
    return () => {
      cancelled = true;
    };
  }, [path]);

  async function toggle() {
    if (saved === null) return;
    setBusy(true);
    try {
      const response = saved
        ? await clientApi.delete<GlossaryBookmarkResponse>(
            path,
            `saved-term-remove-${slug}`,
            undefined,
            { successMessage: "Removed from Saved" },
          )
        : await clientApi.put<GlossaryBookmarkResponse>(path, {}, `saved-term-save-${slug}`, {
            successMessage: "Saved. Find it under Saved.",
          });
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
      className="inline-flex shrink-0 items-center gap-2 rounded-xl border border-[var(--fba-bdr)] bg-[var(--fba-surf)] px-3 py-1.5 text-[14px] font-semibold text-[var(--fba-tx)] hover:bg-[var(--fba-bg2)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--fba-ind)] disabled:opacity-60"
    >
      <Icon
        className={saved ? "h-4 w-4 fill-[var(--fba-ind)] text-[var(--fba-ind)]" : "h-4 w-4"}
        aria-hidden="true"
      />
      {saved ? "Saved" : "Save"}
    </button>
  );
}
