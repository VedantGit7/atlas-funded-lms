"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Bookmark, Search } from "lucide-react";
import type { MyBookmark } from "@atlas/contracts/bookmarks/bookmarks.schemas";
import { clientApi } from "../../lib/client-api";
import { formatDate } from "../../lib/format/academy-format";

function savedOn(iso: string): string {
  return formatDate(iso, { day: "numeric", month: "short" });
}

/** Saved lessons grouped by course, with a note on each and a filter. */
export function SavedLessonsClient({
  initialItems,
  hasSavedTerms = false,
}: {
  initialItems: MyBookmark[];
  /** Saved glossary terms are listed below, so an empty list is one line. */
  hasSavedTerms?: boolean;
}) {
  const [items, setItems] = useState(initialItems);
  const [filter, setFilter] = useState("");
  const [editingId, setEditingId] = useState("");
  const [noteDraft, setNoteDraft] = useState("");
  const [busyId, setBusyId] = useState("");

  const groups = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    const shown = needle
      ? items.filter((item) =>
          [item.lessonTitle, item.courseTitle, item.moduleTitle, item.note ?? ""].some((text) =>
            text.toLowerCase().includes(needle),
          ),
        )
      : items;
    const byCourse = new Map<string, { title: string; items: MyBookmark[] }>();
    for (const item of shown) {
      const group = byCourse.get(item.courseId) ?? { title: item.courseTitle, items: [] };
      group.items.push(item);
      byCourse.set(item.courseId, group);
    }
    return [...byCourse.entries()];
  }, [items, filter]);

  async function saveNote(item: MyBookmark) {
    setBusyId(item.id);
    try {
      const note = noteDraft.trim();
      await clientApi.put(
        `/api/v1/lessons/${encodeURIComponent(item.lessonId)}/bookmark`,
        { note: note || null },
        `bookmark-note-${item.lessonId}`,
        { successMessage: "Note saved" },
      );
      setItems((current) =>
        current.map((entry) => (entry.id === item.id ? { ...entry, note: note || null } : entry)),
      );
      setEditingId("");
    } catch {
      // The client shows the error.
    } finally {
      setBusyId("");
    }
  }

  async function remove(item: MyBookmark) {
    setBusyId(item.id);
    try {
      await clientApi.delete(
        `/api/v1/lessons/${encodeURIComponent(item.lessonId)}/bookmark`,
        `bookmark-remove-${item.lessonId}`,
        undefined,
        { successMessage: "Removed from Saved" },
      );
      setItems((current) => current.filter((entry) => entry.id !== item.id));
    } catch {
      // The client shows the error.
    } finally {
      setBusyId("");
    }
  }

  if (items.length === 0 && hasSavedTerms) {
    return (
      <p className="mx-auto w-full max-w-3xl text-sm text-muted-foreground">
        No saved lessons yet. Press Save at the top of any lesson to keep it here.
      </p>
    );
  }

  if (items.length === 0) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-dashed border-border p-8 text-center">
        <Bookmark className="mx-auto h-8 w-8 text-muted-foreground" aria-hidden="true" />
        <h2 className="mt-3 text-lg font-semibold text-foreground">Nothing saved yet</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Press Save at the top of any lesson or glossary term to keep it here.
        </p>
        <Link
          href="/courses"
          className="mt-4 inline-flex rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
        >
          Go to your courses
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {items.length === 1 ? "1 saved lesson" : `${items.length} saved lessons`}
        </p>
        <label className="relative block w-full sm:w-72">
          <span className="sr-only">Filter saved lessons</span>
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <input
            type="search"
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
            }}
            placeholder="Filter by lesson, course or note"
            className="w-full rounded-xl border border-border bg-background py-2 pl-9 pr-3 text-sm text-foreground outline-none focus:border-primary"
          />
        </label>
      </div>

      {groups.length === 0 ? (
        <p className="text-sm text-muted-foreground">No saved lesson matches that.</p>
      ) : (
        groups.map(([courseId, group]) => (
          <section key={courseId} aria-labelledby={`saved-${courseId}`}>
            <h2 id={`saved-${courseId}`} className="text-base font-semibold text-foreground">
              <Link href={`/courses/${courseId}`} className="hover:underline">
                {group.title}
              </Link>
            </h2>
            <ul className="mt-2 divide-y divide-border rounded-2xl border border-border bg-card">
              {group.items.map((item) => (
                <li key={item.id} className="p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <Link
                        href={`/courses/${item.courseId}/lessons/${item.lessonId}`}
                        className="font-medium text-foreground hover:underline"
                      >
                        {item.lessonTitle}
                      </Link>
                      <p className="text-sm text-muted-foreground">
                        {item.moduleTitle}. Saved {savedOn(item.savedAt)}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        className="rounded-lg border border-border px-3 py-1.5 text-sm text-foreground hover:bg-muted"
                        onClick={() => {
                          setEditingId(item.id);
                          setNoteDraft(item.note ?? "");
                        }}
                      >
                        {item.note ? "Edit note" : "Add note"}
                      </button>
                      <button
                        type="button"
                        disabled={busyId === item.id}
                        className="rounded-lg border border-border px-3 py-1.5 text-sm text-foreground hover:bg-muted disabled:opacity-60"
                        onClick={() => void remove(item)}
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                  {editingId === item.id ? (
                    <form
                      className="mt-3 space-y-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void saveNote(item);
                      }}
                    >
                      <label className="block text-sm">
                        <span className="sr-only">Note for {item.lessonTitle}</span>
                        <textarea
                          value={noteDraft}
                          maxLength={500}
                          rows={2}
                          onChange={(e) => {
                            setNoteDraft(e.target.value);
                          }}
                          placeholder="Why you saved it, or what to look at again"
                          className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-primary"
                        />
                      </label>
                      <div className="flex gap-2">
                        <button
                          type="submit"
                          disabled={busyId === item.id}
                          className="rounded-lg bg-primary px-3 py-1.5 text-sm font-semibold text-primary-foreground disabled:opacity-60"
                        >
                          Save note
                        </button>
                        <button
                          type="button"
                          className="rounded-lg px-3 py-1.5 text-sm text-muted-foreground hover:text-foreground"
                          onClick={() => {
                            setEditingId("");
                          }}
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  ) : item.note ? (
                    <p className="mt-2 max-w-[65ch] rounded-xl bg-muted/50 px-3 py-2 text-sm text-foreground">
                      {item.note}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}
