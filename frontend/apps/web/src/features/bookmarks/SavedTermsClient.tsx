"use client";

import Link from "next/link";
import { useState } from "react";
import type { MySavedTerm } from "@atlas/contracts/bookmarks/bookmarks.schemas";
import { clientApi } from "../../lib/client-api";
import { formatDate } from "../../lib/format/academy-format";

/** Saved glossary terms on the Saved page (competitor plan #9). */
export function SavedTermsClient({ initialItems }: { initialItems: MySavedTerm[] }) {
  const [items, setItems] = useState(initialItems);
  const [busySlug, setBusySlug] = useState("");

  async function remove(item: MySavedTerm) {
    setBusySlug(item.slug);
    try {
      await clientApi.delete(
        `/api/v1/me/saved-terms/${encodeURIComponent(item.slug)}`,
        `saved-term-remove-${item.slug}`,
        undefined,
        { successMessage: "Removed from Saved" },
      );
      setItems((current) => current.filter((entry) => entry.id !== item.id));
    } catch {
      // The client shows the error.
    } finally {
      setBusySlug("");
    }
  }

  if (items.length === 0) return null;

  return (
    <section aria-labelledby="saved-terms" className="mx-auto w-full max-w-3xl">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 id="saved-terms" className="text-base font-semibold text-foreground">
          Glossary terms
        </h2>
        <Link href="/glossary" className="text-sm text-primary hover:underline">
          Open the glossary
        </Link>
      </div>
      <ul className="mt-2 divide-y divide-border rounded-2xl border border-border bg-card">
        {items.map((item) => (
          <li key={item.id} className="flex flex-wrap items-start justify-between gap-3 p-4">
            <div className="min-w-0 max-w-[65ch]">
              <Link
                href={`/glossary/${item.slug}`}
                className="font-medium text-foreground hover:underline"
              >
                {item.term}
              </Link>
              <p className="mt-0.5 text-sm text-muted-foreground">{item.shortDefinition}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {item.category ? `${item.category}. ` : ""}Saved{" "}
                {formatDate(item.savedAt, { day: "numeric", month: "short" })}
              </p>
            </div>
            <button
              type="button"
              disabled={busySlug === item.slug}
              className="rounded-lg border border-border px-3 py-1.5 text-sm text-foreground hover:bg-muted disabled:opacity-60"
              onClick={() => void remove(item)}
            >
              Remove
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
