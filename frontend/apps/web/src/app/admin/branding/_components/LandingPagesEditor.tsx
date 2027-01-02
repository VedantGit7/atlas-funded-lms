"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { ExternalLink, Loader2, Plus, Trash2 } from "lucide-react";
import {
  UpdateLandingPagesRequestSchema,
  type LandingPageEntry,
} from "@atlas/contracts/domain-branding/schemas/landing-pages";
import { ClientApiError, clientApi } from "../../../../lib/client-api";
import { LinkFields, TextField } from "./HomePageEditor";

/**
 * Admin › Branding › Landing pages (competitor plan #5): extra public pages at
 * `/p/{address}`, such as one per city ("trading course in Chennai") or one
 * per campaign. Each has its own words and its own title and description for
 * search results. Published pages are listed in the sitemap.
 */

type PageForm = {
  key: string;
  slug: string;
  headline: string;
  subheadline: string;
  trustProof: string;
  buttonLabel: string;
  buttonHref: string;
  footerText: string;
  metaTitle: string;
  metaDescription: string;
};

let nextKey = 0;
function newKey(): string {
  nextKey += 1;
  return `page-${String(nextKey)}`;
}

function toForm(page: LandingPageEntry): PageForm {
  return {
    key: newKey(),
    slug: page.slug,
    headline: page.headline,
    subheadline: page.subheadline ?? "",
    trustProof: page.trustProof ?? "",
    buttonLabel: page.primaryCta?.label ?? "",
    buttonHref: page.primaryCta?.href ?? "",
    footerText: page.footerText ?? "",
    metaTitle: page.metaTitle ?? "",
    metaDescription: page.metaDescription ?? "",
  };
}

function toPayload(pages: PageForm[]) {
  return {
    pages: pages.map((page) => ({
      slug: page.slug.trim().toLowerCase(),
      headline: page.headline.trim(),
      subheadline: page.subheadline,
      trustProof: page.trustProof,
      footerText: page.footerText,
      metaTitle: page.metaTitle,
      metaDescription: page.metaDescription,
      ...(page.buttonLabel.trim() && page.buttonHref.trim()
        ? { primaryCta: { label: page.buttonLabel.trim(), href: page.buttonHref.trim() } }
        : {}),
    })),
  };
}

/** "Chennai trading course" → "chennai-trading-course". */
export function slugFromHeadline(headline: string): string {
  return headline
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
}

const FIELD_LABELS: Record<string, string> = {
  slug: "Page address",
  headline: "Headline",
  subheadline: "Sub-headline",
  trustProof: "Trust line",
  footerText: "Footer text",
  metaTitle: "Search title",
  metaDescription: "Search description",
  primaryCta: "Button",
};

export function LandingPagesEditor({ initial }: { initial: LandingPageEntry[] }) {
  const router = useRouter();
  const [pages, setPages] = useState<PageForm[]>(() => initial.map(toForm));
  const [savedJson, setSavedJson] = useState(() => JSON.stringify(toPayload(initial.map(toForm))));
  const [busy, setBusy] = useState<null | "save" | "publish">(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  const payload = useMemo(() => toPayload(pages), [pages]);
  const dirty = JSON.stringify(payload) !== savedJson;

  function update(key: string, next: Partial<PageForm>) {
    setPages((current) =>
      current.map((page) => {
        if (page.key !== key) return page;
        const merged = { ...page, ...next };
        // The address follows the headline until the admin types their own.
        if (next.headline !== undefined && page.slug === slugFromHeadline(page.headline)) {
          merged.slug = slugFromHeadline(next.headline);
        }
        return merged;
      }),
    );
    setStatus(null);
  }

  function addPage() {
    setPages((current) => [
      ...current,
      {
        key: newKey(),
        slug: "",
        headline: "",
        subheadline: "",
        trustProof: "",
        buttonLabel: "",
        buttonHref: "",
        footerText: "",
        metaTitle: "",
        metaDescription: "",
      },
    ]);
    setStatus(null);
  }

  function removePage(key: string) {
    setPages((current) => current.filter((page) => page.key !== key));
    setStatus(null);
  }

  function validate(): boolean {
    const parsed = UpdateLandingPagesRequestSchema.safeParse(payload);
    if (parsed.success) return true;
    const issue = parsed.error.issues[0];
    if (!issue) {
      setError("Some fields need attention.");
      return false;
    }
    const index = typeof issue.path[1] === "number" ? issue.path[1] : null;
    const field = typeof issue.path[2] === "string" ? issue.path[2] : null;
    const where =
      index !== null
        ? `Page ${String(index + 1)}${field ? `, ${FIELD_LABELS[field] ?? field}` : ""}: `
        : "";
    setError(`${where}${issue.message}`);
    return false;
  }

  async function save(): Promise<boolean> {
    setError(null);
    if (!validate()) return false;
    try {
      await clientApi.put("/api/v1/branding/landing-pages", payload, "landing-pages-update");
      setSavedJson(JSON.stringify(payload));
      return true;
    } catch (caught) {
      setError(
        caught instanceof ClientApiError
          ? caught.message
          : "Could not save your changes. Please try again.",
      );
      return false;
    }
  }

  async function onSave() {
    setBusy("save");
    setStatus(null);
    const ok = await save();
    setBusy(null);
    if (ok) setStatus("Saved as a draft. Publish to put the pages live.");
  }

  async function onPublish() {
    setBusy("publish");
    setStatus(null);
    try {
      const ok = await save();
      if (!ok) return;
      await clientApi.post("/api/v1/branding/publish", null, "branding-publish");
      setStatus("Published. The pages are live and listed for search engines.");
      router.refresh();
    } catch (caught) {
      setError(
        caught instanceof ClientApiError ? caught.message : "Could not publish. Please try again.",
      );
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="mx-auto max-w-3xl pb-28">
      <header>
        <h1 className="text-2xl font-bold tracking-tight text-[var(--admin-on-surface)]">
          Landing pages
        </h1>
        <p className="mt-1 max-w-[65ch] text-sm leading-relaxed text-[var(--admin-on-surface-variant)]">
          Extra pages with their own address, such as one for each city you teach in or one for a
          campaign. Each gets its own title and description in search results.
        </p>
      </header>

      {error ? (
        <p
          role="alert"
          className="mt-6 rounded-lg border border-[var(--admin-danger)]/40 bg-[var(--admin-danger)]/10 px-4 py-3 text-sm text-[var(--admin-danger)]"
        >
          {error}
        </p>
      ) : null}
      {status ? (
        <p
          role="status"
          className="mt-6 rounded-lg border border-[var(--admin-border)] bg-[var(--admin-surface-low)] px-4 py-3 text-sm text-[var(--admin-on-surface)]"
        >
          {status}
        </p>
      ) : null}

      <div className="mt-6 space-y-4">
        {pages.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[var(--admin-border)] px-6 py-10 text-center">
            <p className="text-sm font-semibold text-[var(--admin-on-surface)]">
              No landing pages yet
            </p>
            <p className="mt-1 text-sm text-[var(--admin-on-surface-variant)]">
              Add one to get a page such as /p/trading-course-chennai.
            </p>
          </div>
        ) : null}

        {pages.map((page, index) => (
          <section
            key={page.key}
            aria-label={`Page ${String(index + 1)}`}
            className="overflow-hidden rounded-xl border border-[var(--admin-border)] bg-[var(--admin-surface)] shadow-sm"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--admin-border)] px-5 py-3">
              <p className="min-w-0 truncate text-sm font-semibold text-[var(--admin-on-surface)]">
                {page.headline.trim() || `Page ${String(index + 1)}`}
              </p>
              <div className="flex items-center gap-1">
                {page.slug && !dirty ? (
                  <a
                    href={`/p/${page.slug}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold text-[var(--admin-primary)] hover:bg-[var(--admin-surface-high)]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    View
                  </a>
                ) : null}
                <button
                  type="button"
                  onClick={() => {
                    removePage(page.key);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold text-[var(--admin-on-surface-variant)] hover:bg-[var(--admin-surface-high)] hover:text-[var(--admin-danger)]"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Remove
                </button>
              </div>
            </div>
            <div className="space-y-5 px-5 py-5">
              <TextField
                id={`${page.key}-headline`}
                label="Headline"
                value={page.headline}
                max={200}
                onChange={(headline) => {
                  update(page.key, { headline });
                }}
              />
              <div className="space-y-2">
                <label
                  htmlFor={`${page.key}-slug`}
                  className="text-sm font-semibold text-[var(--admin-on-surface)]"
                >
                  Page address
                </label>
                <div className="flex items-stretch overflow-hidden rounded-lg border border-[var(--admin-border)] focus-within:border-[var(--admin-primary)] focus-within:ring-2 focus-within:ring-[var(--admin-primary)]/30">
                  <span className="flex items-center bg-[var(--admin-surface-low)] px-3 text-sm text-[var(--admin-on-surface-variant)]">
                    /p/
                  </span>
                  <input
                    id={`${page.key}-slug`}
                    value={page.slug}
                    maxLength={60}
                    aria-describedby={`${page.key}-slug-hint`}
                    onChange={(event) => {
                      update(page.key, { slug: event.target.value.toLowerCase() });
                    }}
                    className="min-w-0 flex-1 bg-[var(--admin-surface)] px-3 py-2.5 text-sm text-[var(--admin-on-surface)] outline-none"
                  />
                </div>
                <p
                  id={`${page.key}-slug-hint`}
                  className="text-xs text-[var(--admin-on-surface-variant)]"
                >
                  Lowercase letters, numbers and hyphens. Changing it later breaks links already
                  shared.
                </p>
              </div>
              <TextField
                id={`${page.key}-sub`}
                label="Sub-headline"
                value={page.subheadline}
                max={500}
                multiline
                onChange={(subheadline) => {
                  update(page.key, { subheadline });
                }}
              />
              <TextField
                id={`${page.key}-trust`}
                label="Trust line"
                hint="A short line of proof under the headline, such as how many learners joined."
                value={page.trustProof}
                max={300}
                onChange={(trustProof) => {
                  update(page.key, { trustProof });
                }}
              />
              <LinkFields
                id={`${page.key}-cta`}
                label="Main button"
                text={page.buttonLabel}
                href={page.buttonHref}
                onText={(buttonLabel) => {
                  update(page.key, { buttonLabel });
                }}
                onHref={(buttonHref) => {
                  update(page.key, { buttonHref });
                }}
              />
              <TextField
                id={`${page.key}-footer`}
                label="Footer text"
                value={page.footerText}
                max={500}
                multiline
                rows={2}
                onChange={(footerText) => {
                  update(page.key, { footerText });
                }}
              />
              <fieldset className="space-y-4 rounded-lg bg-[var(--admin-surface-low)] p-4">
                <legend className="px-1 text-sm font-semibold text-[var(--admin-on-surface)]">
                  In search results
                </legend>
                <TextField
                  id={`${page.key}-meta-title`}
                  label="Search title"
                  hint="Shown as the link in search results. The headline when left empty."
                  value={page.metaTitle}
                  max={70}
                  onChange={(metaTitle) => {
                    update(page.key, { metaTitle });
                  }}
                />
                <TextField
                  id={`${page.key}-meta-description`}
                  label="Search description"
                  value={page.metaDescription}
                  max={200}
                  multiline
                  rows={2}
                  onChange={(metaDescription) => {
                    update(page.key, { metaDescription });
                  }}
                />
              </fieldset>
            </div>
          </section>
        ))}

        <button
          type="button"
          onClick={addPage}
          disabled={pages.length >= 50}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--admin-border)] px-4 py-4 text-sm font-semibold text-[var(--admin-primary)] transition-colors hover:bg-[var(--admin-surface-high)] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Add a landing page
        </button>
      </div>

      <p className="mt-6 text-xs leading-relaxed text-[var(--admin-on-surface-variant)]">
        Publishing also publishes any other unpublished branding changes.
      </p>

      <footer className="admin-glass fixed inset-x-0 bottom-0 z-30 border-t border-[var(--admin-border)] px-4 py-4 md:px-8 lg:left-[280px]">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3">
          <span className="text-sm text-[var(--admin-on-surface-variant)]" aria-live="polite">
            {dirty ? "Unsaved changes" : "All changes saved"}
          </span>
          <div className="flex items-center gap-3">
            <button
              type="button"
              disabled={busy !== null || !dirty}
              onClick={() => void onSave()}
              className="inline-flex items-center gap-2 rounded-lg border border-[var(--admin-border)] px-5 py-2.5 text-sm font-semibold text-[var(--admin-on-surface)] transition-colors hover:bg-[var(--admin-surface-high)] motion-safe:active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy === "save" ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : null}
              Save draft
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void onPublish()}
              className="inline-flex items-center gap-2 rounded-lg bg-[var(--admin-primary)] px-5 py-2.5 text-sm font-semibold text-[var(--admin-on-primary)] shadow-md transition-all hover:opacity-90 motion-safe:active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy === "publish" ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : null}
              Publish
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
