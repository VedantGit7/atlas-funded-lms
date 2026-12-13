"use client";

import { useEffect } from "react";
import { clientApi } from "../../lib/client-api";

const STORAGE_KEY = "atlas.session.extended-at";
/** Half the API's own once-a-day limit, so a daily visit never misses it. */
export const EXTEND_EVERY_MS = 12 * 60 * 60 * 1000;

let lastExtendedAt = 0;
let extending = false;

function readLastExtendedAt(): number {
  try {
    return Math.max(lastExtendedAt, Number(window.localStorage.getItem(STORAGE_KEY)) || 0);
  } catch {
    // Storage is blocked: this page's own memory is enough.
    return lastExtendedAt;
  }
}

/** Asks for the session to be extended if it's been half a day. */
export async function extendSessionIfDue(now = Date.now()): Promise<void> {
  const last = readLastExtendedAt();
  // A time in the future comes from a clock since corrected; it isn't trusted.
  if (extending || (last <= now && now - last < EXTEND_EVERY_MS)) return;
  extending = true;
  try {
    await clientApi.post("/api/v1/public/auth/session/extend", {}, "session-extend", {
      silent: true,
    });
    lastExtendedAt = now;
    try {
      window.localStorage.setItem(STORAGE_KEY, String(now));
    } catch {
      // Remembered for this page only.
    }
  } catch {
    // Offline or the API is restarting: the next visit tries again.
  } finally {
    extending = false;
  }
}

/**
 * Keeps a remembered session going while someone uses the academy. Phones
 * leave a tab open for weeks and only bring it back to the front, so that
 * counts as a visit as much as loading a page.
 */
export function SessionKeepAlive() {
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") void extendSessionIfDue();
    };
    onVisible();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  return null;
}
