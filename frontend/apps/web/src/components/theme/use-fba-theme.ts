"use client";

import { useCallback, useLayoutEffect, useState } from "react";
import { adoptLegacyBrandThemeChoice, documentIsDark, setDocumentThemeMode } from "./theme-mode";

/**
 * Light/dark state for the brand pages (sign-in, verify email, legal, landing).
 * It follows the same `.dark` class and cookie as the rest of the app, so a
 * dark system theme can be switched off here too, and the choice carries over
 * to the academy after signing in. Returns `darkMode` as `false` until mounted
 * to keep SSR markup stable.
 */
export function useFbaTheme() {
  const [darkMode, setDarkMode] = useState(false);
  const [mounted, setMounted] = useState(false);

  // useLayoutEffect so the state matches the page before paint and the toggle
  // is interactive immediately after hydration.
  useLayoutEffect(() => {
    adoptLegacyBrandThemeChoice();
    setMounted(true);
    setDarkMode(documentIsDark());
    const observer = new MutationObserver(() => {
      setDarkMode(documentIsDark());
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });
    return () => {
      observer.disconnect();
    };
  }, []);

  const toggleDark = useCallback(() => {
    const next = documentIsDark() ? "light" : "dark";
    setDocumentThemeMode(next);
    setDarkMode(next === "dark");
  }, []);

  return { darkMode: mounted && darkMode, toggleDark, mounted };
}
