"use client";

import { ATLAS_UI_MODE_COOKIE } from "../../lib/auth-cookies";
import { clientApi } from "../../lib/client-api";

/**
 * The one light/dark switch for every screen. The `.dark` class on <html> is
 * what every stylesheet follows (the app's tokens and the brand `.fba-scope`
 * pages alike), and the `atlas_ui_mode` cookie is what ThemeInitScript and the
 * server read on the next load. Screens used to keep separate switches (a
 * localStorage flag on sign-in and legal pages), which could not undo a `.dark`
 * class set from a dark system theme, so those pages stayed dark.
 */

/** The brand pages' old per-browser flag, moved into the cookie once. */
const LEGACY_FBA_DARK_KEY = "fba-dark";

export function documentIsDark(): boolean {
  if (typeof document === "undefined") return false;
  return document.documentElement.classList.contains("dark");
}

function hasModeCookie(): boolean {
  return new RegExp(`(?:^|; )${ATLAS_UI_MODE_COOKIE}=`).test(document.cookie);
}

function writeModeCookie(mode: "light" | "dark"): void {
  document.cookie = `${ATLAS_UI_MODE_COOKIE}=${mode}; path=/; max-age=31536000; samesite=lax`;
}

/**
 * Applies an explicit light or dark choice now and for later visits. With
 * `saveToAccount` (signed-in academy screens) it is also saved to the member's
 * appearance setting, which Settings › Appearance re-applies when it opens;
 * a failed save is ignored because the choice already holds in this browser.
 * Quick repeated clicks save only the last choice, so an older save can't
 * land after a newer one.
 */
export function setDocumentThemeMode(
  mode: "light" | "dark",
  options: { saveToAccount?: boolean } = {},
): void {
  document.documentElement.classList.toggle("dark", mode === "dark");
  writeModeCookie(mode);
  if (options.saveToAccount) {
    if (pendingAccountSave !== null) window.clearTimeout(pendingAccountSave);
    pendingAccountSave = window.setTimeout(() => {
      pendingAccountSave = null;
      void clientApi
        .put("/api/v1/me/preferences", { appearance: { mode } }, "appearance-mode", {
          silent: true,
        })
        .catch(() => undefined);
    }, ACCOUNT_SAVE_DELAY_MS);
  }
}

const ACCOUNT_SAVE_DELAY_MS = 400;
let pendingAccountSave: number | null = null;

/**
 * Carries a choice made on the brand pages before they shared this switch.
 * Only used when no cookie exists yet, so it never overrides a newer choice.
 */
export function adoptLegacyBrandThemeChoice(): void {
  try {
    const legacy = localStorage.getItem(LEGACY_FBA_DARK_KEY);
    if (legacy === null) return;
    localStorage.removeItem(LEGACY_FBA_DARK_KEY);
    if (!hasModeCookie()) setDocumentThemeMode(legacy === "true" ? "dark" : "light");
  } catch {
    // Storage blocked (private mode): nothing to carry over.
  }
}
