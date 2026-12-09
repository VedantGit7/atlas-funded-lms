"use client";

import Link from "next/link";
import { useState } from "react";
import { ChevronLeft, Loader2 } from "lucide-react";
import { ClientApiError, clientApi } from "../../../lib/client-api";
import type { AdminMenuLayout } from "../admin-navigation";
import { generalSettingsBackLinkClassName } from "../general-settings/general-settings-shared";

const bannerClassName =
  "rounded-lg border px-4 py-3 text-sm motion-safe:animate-[admin-banner-in_0.25s_ease-out]";

const LAYOUT_OPTIONS: ReadonlyArray<{
  value: AdminMenuLayout;
  title: string;
  description: string;
}> = [
  {
    value: "simple",
    title: "Simple",
    description:
      "Your everyday pages only. Setup pages such as Branding, Roles, Notifications and Audit log stay on Settings, so nothing is listed twice.",
  },
  {
    value: "full",
    title: "Full (previous menu)",
    description:
      "Every page in the menu, as it was before. Use this if you miss something in the simple menu.",
  },
];

export function AdminMenuLayoutPage({ initialLayout }: { initialLayout: AdminMenuLayout }) {
  const [layout, setLayout] = useState<AdminMenuLayout>(initialLayout);
  const [saved, setSaved] = useState<AdminMenuLayout>(initialLayout);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dirty = layout !== saved;

  async function onSave() {
    setSaving(true);
    setError(null);
    try {
      await clientApi.put<{ data: { layout: AdminMenuLayout } }>(
        "/api/v1/tenant-settings/admin-menu",
        { layout },
        "admin-menu-update",
      );
      setSaved(layout);
      // The menu is drawn by the admin layout on the server: reload the page
      // so it shows the new menu straight away.
      window.location.reload();
    } catch (caught) {
      setError(
        caught instanceof ClientApiError
          ? caught.message
          : "Could not save your changes. Please try again.",
      );
      setSaving(false);
    }
  }

  return (
    <>
      <div className="mx-auto max-w-3xl space-y-8 pb-28">
        <Link href="/admin/settings" prefetch={false} className={generalSettingsBackLinkClassName}>
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          Settings
        </Link>

        <header className="space-y-2">
          <h1 className="text-2xl font-bold tracking-tight text-[var(--admin-on-surface)] sm:text-3xl">
            Admin menu
          </h1>
          <p className="max-w-2xl text-sm leading-relaxed text-[var(--admin-on-surface-variant)]">
            Choose how much the side menu shows for everyone who manages this academy. Every page
            stays available from Settings and search either way.
          </p>
        </header>

        {error ? (
          <p
            role="alert"
            className={`${bannerClassName} border-[var(--admin-danger)]/30 bg-[var(--admin-danger)]/10 text-[var(--admin-danger)]`}
          >
            {error}
          </p>
        ) : null}

        <fieldset className="space-y-3">
          <legend className="sr-only">Menu</legend>
          {LAYOUT_OPTIONS.map((option) => {
            const selected = layout === option.value;
            return (
              <label
                key={option.value}
                className={[
                  "flex cursor-pointer items-start gap-3.5 rounded-xl border bg-[var(--admin-surface)] p-5 shadow-sm motion-safe:transition-[border-color,box-shadow] motion-safe:duration-200",
                  selected
                    ? "border-[var(--admin-primary)]/60 ring-1 ring-[var(--admin-primary)]/30"
                    : "border-[var(--admin-border)] hover:border-[var(--admin-outline)]",
                ].join(" ")}
              >
                <input
                  type="radio"
                  name="admin-menu-layout"
                  value={option.value}
                  checked={selected}
                  onChange={() => {
                    setLayout(option.value);
                  }}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--admin-primary)] focus-visible:ring-2 focus-visible:ring-[var(--admin-primary)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--admin-bg)]"
                />
                <span className="min-w-0">
                  <span className="flex flex-wrap items-center gap-2 text-sm font-semibold text-[var(--admin-on-surface)]">
                    {option.title}
                    {option.value === saved ? (
                      <span className="rounded-full bg-[var(--admin-surface-high)] px-2 py-0.5 text-xs font-medium text-[var(--admin-on-surface-variant)]">
                        In use
                      </span>
                    ) : null}
                  </span>
                  <span className="mt-1 block text-sm leading-relaxed text-[var(--admin-on-surface-variant)]">
                    {option.description}
                  </span>
                </span>
              </label>
            );
          })}
        </fieldset>
      </div>

      <footer className="admin-glass fixed inset-x-0 bottom-0 z-30 border-t border-[var(--admin-border)] px-4 py-4 motion-safe:animate-[admin-slide-up_0.35s_cubic-bezier(0.16,1,0.3,1)] md:px-8 lg:left-[280px]">
        <div className="mx-auto flex max-w-3xl items-center gap-3">
          <button
            type="button"
            disabled={!dirty || saving}
            onClick={() => void onSave()}
            className="inline-flex items-center gap-2 rounded-lg bg-[var(--admin-primary)] px-6 py-2.5 text-sm font-semibold text-[var(--admin-on-primary)] shadow-md transition-all hover:opacity-90 motion-safe:active:scale-[0.98] disabled:cursor-not-allowed disabled:bg-[var(--admin-surface-high)] disabled:text-[var(--admin-on-surface-variant)] disabled:opacity-100 disabled:shadow-none"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
            Save
          </button>
          <button
            type="button"
            disabled={!dirty || saving}
            onClick={() => {
              setLayout(saved);
              setError(null);
            }}
            className="rounded-lg border border-[var(--admin-border)] px-5 py-2.5 text-sm font-semibold text-[var(--admin-on-surface)] transition-colors hover:bg-[var(--admin-surface-high)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            Cancel
          </button>
        </div>
      </footer>
    </>
  );
}
