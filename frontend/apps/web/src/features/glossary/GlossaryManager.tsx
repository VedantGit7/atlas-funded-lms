"use client";

import { useMemo, useState } from "react";
import { ExternalLink, Loader2, Plus, Search, Trash2, X } from "lucide-react";
import type { GlossaryTerm } from "@atlas/contracts/glossary/glossary.schemas";
import { ClientApiError, clientApi } from "../../lib/client-api";

/**
 * Studio › Glossary (competitor plan #3): write the academy's terms, publish
 * them to the public A to Z, and link related terms. Lessons link a word to a
 * term with `[word](glossary:address)`.
 */

type Draft = {
  id: string | null;
  term: string;
  slug: string;
  shortDefinition: string;
  body: string;
  category: string;
  aliases: string;
  relatedSlugs: string[];
  published: boolean;
};

const EMPTY: Draft = {
  id: null,
  term: "",
  slug: "",
  shortDefinition: "",
  body: "",
  category: "",
  aliases: "",
  relatedSlugs: [],
  published: false,
};

const fieldClass =
  "w-full rounded-lg border border-[var(--admin-border)] bg-[var(--admin-surface)] px-3.5 py-2.5 text-sm text-[var(--admin-on-surface)] outline-none transition-all placeholder:text-[var(--admin-on-surface-variant)] focus:border-[var(--admin-primary)] focus:ring-2 focus:ring-[var(--admin-primary)]/30";
const labelClass = "text-sm font-semibold text-[var(--admin-on-surface)]";
const hintClass = "text-xs text-[var(--admin-on-surface-variant)]";

export function slugOfTerm(term: string): string {
  return term
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
}

function toDraft(term: GlossaryTerm): Draft {
  return {
    id: term.id,
    term: term.term,
    slug: term.slug,
    shortDefinition: term.shortDefinition,
    body: term.body ?? "",
    category: term.category ?? "",
    aliases: term.aliases.join(", "),
    relatedSlugs: term.relatedSlugs,
    published: term.status === "PUBLISHED",
  };
}

function toBody(draft: Draft) {
  return {
    term: draft.term.trim(),
    ...(draft.slug.trim() ? { slug: draft.slug.trim() } : {}),
    shortDefinition: draft.shortDefinition.trim(),
    body: draft.body,
    category: draft.category,
    aliases: draft.aliases
      .split(",")
      .map((alias) => alias.trim())
      .filter(Boolean),
    relatedSlugs: draft.relatedSlugs,
    status: draft.published ? "PUBLISHED" : "DRAFT",
  };
}

export function GlossaryManager({ initial }: { initial: GlossaryTerm[] }) {
  const [terms, setTerms] = useState(initial);
  const [filter, setFilter] = useState("");
  const [draft, setDraft] = useState<Draft | null>(initial.length === 0 ? EMPTY : null);
  const [busy, setBusy] = useState<null | "save" | "delete">(null);
  const [error, setError] = useState<string | null>(null);

  const visible = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return q
      ? terms.filter(
          (term) =>
            term.term.toLowerCase().includes(q) ||
            term.aliases.some((alias) => alias.toLowerCase().includes(q)),
        )
      : terms;
  }, [terms, filter]);

  const published = terms.filter((term) => term.status === "PUBLISHED").length;

  function edit(next: Partial<Draft>) {
    setDraft((current) => {
      if (!current) return current;
      const merged = { ...current, ...next };
      // The address follows the term until someone types their own.
      if (next.term !== undefined && current.slug === slugOfTerm(current.term)) {
        merged.slug = slugOfTerm(next.term);
      }
      return merged;
    });
    setError(null);
  }

  async function save() {
    if (!draft) return;
    setBusy("save");
    setError(null);
    try {
      const body = toBody(draft);
      const options = {
        successMessage: draft.published ? "Saved and published." : "Saved as a draft.",
      };
      const response = draft.id
        ? await clientApi.put<{ data: GlossaryTerm }>(
            `/api/v1/glossary/${draft.id}`,
            body,
            "glossary-update",
            options,
          )
        : await clientApi.post<{ data: GlossaryTerm }>(
            "/api/v1/glossary",
            body,
            "glossary-create",
            options,
          );
      const saved = response.data;
      setTerms((current) =>
        [...current.filter((term) => term.id !== saved.id), saved].sort((a, b) =>
          a.term.localeCompare(b.term, undefined, { sensitivity: "base" }),
        ),
      );
      setDraft(toDraft(saved));
    } catch (caught) {
      setError(caught instanceof ClientApiError ? caught.message : "Could not save the term.");
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    if (!draft?.id) return;
    if (
      !window.confirm(
        `Delete “${draft.term}”? Lessons that link to it show the word as plain text.`,
      )
    ) {
      return;
    }
    setBusy("delete");
    try {
      await clientApi.delete(`/api/v1/glossary/${draft.id}`, "glossary-delete", undefined, {
        successMessage: "Term deleted.",
      });
      setTerms((current) => current.filter((term) => term.id !== draft.id));
      setDraft(null);
    } catch (caught) {
      setError(caught instanceof ClientApiError ? caught.message : "Could not delete the term.");
    } finally {
      setBusy(null);
    }
  }

  const relatedOptions = terms.filter(
    (term) => term.slug !== draft?.slug && !draft?.relatedSlugs.includes(term.slug),
  );

  return (
    <main className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--admin-on-surface)] md:text-3xl">
            Glossary
          </h1>
          <p className="mt-0.5 max-w-[65ch] text-sm text-[var(--admin-on-surface-variant)]">
            {terms.length === 0
              ? "Explain the words your lessons use. Published terms get a public page each."
              : `${String(terms.length)} ${terms.length === 1 ? "term" : "terms"}, ${String(published)} published.`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {published > 0 ? (
            <a
              href="/glossary"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 rounded-lg border border-[var(--admin-border)] px-4 py-2.5 text-sm font-semibold text-[var(--admin-on-surface)] hover:bg-[var(--admin-surface-high)]"
            >
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
              View glossary
            </a>
          ) : null}
          <button
            type="button"
            onClick={() => {
              setDraft(EMPTY);
              setError(null);
            }}
            className="inline-flex items-center gap-2 rounded-lg bg-[var(--admin-primary)] px-4 py-2.5 text-sm font-semibold text-[var(--admin-on-primary)] shadow-md hover:opacity-90"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            New term
          </button>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
        <aside className="rounded-xl border border-[var(--admin-border)] bg-[var(--admin-surface)] shadow-sm">
          <div className="border-b border-[var(--admin-border)] p-3">
            <label htmlFor="glossary-filter" className="sr-only">
              Find a term
            </label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--admin-on-surface-variant)]"
                aria-hidden="true"
              />
              <input
                id="glossary-filter"
                value={filter}
                onChange={(event) => {
                  setFilter(event.target.value);
                }}
                placeholder="Find a term"
                className={`${fieldClass} pl-9`}
              />
            </div>
          </div>
          {visible.length === 0 ? (
            <p className="p-4 text-sm text-[var(--admin-on-surface-variant)]">
              {terms.length === 0 ? "No terms yet." : "No terms match."}
            </p>
          ) : (
            <ul className="max-h-[60vh] divide-y divide-[var(--admin-border)] overflow-y-auto">
              {visible.map((term) => (
                <li key={term.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setDraft(toDraft(term));
                      setError(null);
                    }}
                    aria-current={draft?.id === term.id ? "true" : undefined}
                    className={`flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm transition-colors hover:bg-[var(--admin-surface-low)] ${
                      draft?.id === term.id ? "bg-[var(--admin-surface-low)]" : ""
                    }`}
                  >
                    <span className="min-w-0 truncate font-medium text-[var(--admin-on-surface)]">
                      {term.term}
                    </span>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                        term.status === "PUBLISHED"
                          ? "bg-[var(--admin-success)]/15 text-[var(--admin-success)]"
                          : "bg-[var(--admin-surface-high)] text-[var(--admin-on-surface-variant)]"
                      }`}
                    >
                      {term.status === "PUBLISHED" ? "Published" : "Draft"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>

        {draft ? (
          <section
            aria-label={draft.id ? `Edit ${draft.term}` : "New term"}
            className="space-y-5 rounded-xl border border-[var(--admin-border)] bg-[var(--admin-surface)] p-6 shadow-sm"
          >
            {error ? (
              <p
                role="alert"
                className="rounded-lg border border-[var(--admin-danger)]/30 bg-[var(--admin-danger)]/10 px-4 py-3 text-sm text-[var(--admin-danger)]"
              >
                {error}
              </p>
            ) : null}
            <div className="grid gap-5 sm:grid-cols-2">
              <div className="space-y-2">
                <label htmlFor="glossary-term" className={labelClass}>
                  Term
                </label>
                <input
                  id="glossary-term"
                  value={draft.term}
                  maxLength={120}
                  onChange={(event) => {
                    edit({ term: event.target.value });
                  }}
                  className={fieldClass}
                />
              </div>
              <div className="space-y-2">
                <label htmlFor="glossary-slug" className={labelClass}>
                  Page address
                </label>
                <div className="flex items-stretch overflow-hidden rounded-lg border border-[var(--admin-border)] focus-within:border-[var(--admin-primary)] focus-within:ring-2 focus-within:ring-[var(--admin-primary)]/30">
                  <span className="flex items-center bg-[var(--admin-surface-low)] px-3 text-sm text-[var(--admin-on-surface-variant)]">
                    /glossary/
                  </span>
                  <input
                    id="glossary-slug"
                    value={draft.slug}
                    maxLength={80}
                    onChange={(event) => {
                      edit({ slug: event.target.value.toLowerCase() });
                    }}
                    className="min-w-0 flex-1 bg-[var(--admin-surface)] px-3 py-2.5 text-sm text-[var(--admin-on-surface)] outline-none"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label htmlFor="glossary-short" className={labelClass}>
                  Short definition
                </label>
                <span className={`${hintClass} tabular-nums`}>
                  {draft.shortDefinition.length}/300
                </span>
              </div>
              <textarea
                id="glossary-short"
                rows={2}
                value={draft.shortDefinition}
                maxLength={300}
                aria-describedby="glossary-short-hint"
                onChange={(event) => {
                  edit({ shortDefinition: event.target.value });
                }}
                className={`${fieldClass} resize-y`}
              />
              <p id="glossary-short-hint" className={hintClass}>
                One or two sentences. Lessons show this when a learner points at the word.
              </p>
            </div>

            <div className="space-y-2">
              <label htmlFor="glossary-body" className={labelClass}>
                Longer explanation (optional)
              </label>
              <textarea
                id="glossary-body"
                rows={8}
                value={draft.body}
                maxLength={10000}
                aria-describedby="glossary-body-hint"
                onChange={(event) => {
                  edit({ body: event.target.value });
                }}
                className={`${fieldClass} resize-y font-mono text-[13px]`}
              />
              <p id="glossary-body-hint" className={hintClass}>
                Shown on the term&apos;s page. Markdown works: **bold**, lists, links and [other
                terms](glossary:address).
              </p>
            </div>

            <div className="grid gap-5 sm:grid-cols-2">
              <div className="space-y-2">
                <label htmlFor="glossary-category" className={labelClass}>
                  Category (optional)
                </label>
                <input
                  id="glossary-category"
                  value={draft.category}
                  maxLength={60}
                  placeholder="Risk management"
                  onChange={(event) => {
                    edit({ category: event.target.value });
                  }}
                  className={fieldClass}
                />
              </div>
              <div className="space-y-2">
                <label htmlFor="glossary-aliases" className={labelClass}>
                  Also called (optional)
                </label>
                <input
                  id="glossary-aliases"
                  value={draft.aliases}
                  placeholder="SL, stop order"
                  aria-describedby="glossary-aliases-hint"
                  onChange={(event) => {
                    edit({ aliases: event.target.value });
                  }}
                  className={fieldClass}
                />
                <p id="glossary-aliases-hint" className={hintClass}>
                  Separate with commas. Search finds the term by these too.
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <label htmlFor="glossary-related" className={labelClass}>
                Related terms
              </label>
              {draft.relatedSlugs.length > 0 ? (
                <ul className="flex flex-wrap gap-2">
                  {draft.relatedSlugs.map((slug) => {
                    const related = terms.find((term) => term.slug === slug);
                    return (
                      <li
                        key={slug}
                        className="inline-flex items-center gap-1 rounded-full bg-[var(--admin-surface-high)] py-1 pl-3 pr-1 text-xs font-semibold text-[var(--admin-on-surface)]"
                      >
                        {related?.term ?? slug}
                        <button
                          type="button"
                          aria-label={`Remove ${related?.term ?? slug}`}
                          onClick={() => {
                            edit({
                              relatedSlugs: draft.relatedSlugs.filter((value) => value !== slug),
                            });
                          }}
                          className="rounded-full p-1 hover:bg-[var(--admin-surface-low)]"
                        >
                          <X className="h-3 w-3" aria-hidden="true" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
              <select
                id="glossary-related"
                value=""
                disabled={relatedOptions.length === 0 || draft.relatedSlugs.length >= 20}
                onChange={(event) => {
                  if (event.target.value) {
                    edit({ relatedSlugs: [...draft.relatedSlugs, event.target.value] });
                  }
                }}
                className={fieldClass}
              >
                <option value="">
                  {relatedOptions.length === 0 ? "No other terms yet" : "Add a related term"}
                </option>
                {relatedOptions.map((term) => (
                  <option key={term.id} value={term.slug}>
                    {term.term}
                  </option>
                ))}
              </select>
            </div>

            {draft.slug ? (
              <p className="rounded-lg bg-[var(--admin-surface-low)] px-4 py-3 text-xs text-[var(--admin-on-surface-variant)]">
                To link a word in a lesson to this term, write{" "}
                <code className="rounded bg-[var(--admin-surface-high)] px-1.5 py-0.5 font-mono text-[var(--admin-on-surface)]">
                  [{draft.term || "word"}](glossary:{draft.slug})
                </code>
              </p>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--admin-border)] pt-5">
              <label className="inline-flex items-center gap-2 text-sm font-medium text-[var(--admin-on-surface)]">
                <input
                  type="checkbox"
                  checked={draft.published}
                  onChange={(event) => {
                    edit({ published: event.target.checked });
                  }}
                  className="h-4 w-4 accent-[var(--admin-primary)]"
                />
                Published on the public glossary
              </label>
              <div className="flex items-center gap-2">
                {draft.id ? (
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => void remove()}
                    className="inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold text-[var(--admin-danger)] hover:bg-[var(--admin-danger)]/10 disabled:opacity-50"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                    Delete
                  </button>
                ) : null}
                <button
                  type="button"
                  disabled={busy !== null || !draft.term.trim() || !draft.shortDefinition.trim()}
                  onClick={() => void save()}
                  className="inline-flex items-center gap-2 rounded-lg bg-[var(--admin-primary)] px-5 py-2.5 text-sm font-semibold text-[var(--admin-on-primary)] shadow-md hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {busy === "save" ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : null}
                  Save
                </button>
              </div>
            </div>
          </section>
        ) : (
          <div className="flex items-center justify-center rounded-xl border border-dashed border-[var(--admin-border)] p-10 text-center text-sm text-[var(--admin-on-surface-variant)]">
            Pick a term to edit, or add a new one.
          </div>
        )}
      </div>
    </main>
  );
}
