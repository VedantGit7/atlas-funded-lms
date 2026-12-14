"use client";

import { useEffect, useState } from "react";
import { detectInstallMode, hideCard, type InstallMode } from "./install-platform";
import { INSTALL_PROMPT_EVENT, isInstalled, runInstallPrompt } from "./install-prompt";

/** What this device can be offered now; null when installed already, or the browser can't. */
export function useInstallMode(): InstallMode | null {
  const [mode, setMode] = useState<InstallMode | null>(null);

  useEffect(() => {
    const update = () => {
      setMode(
        isInstalled() ? null : detectInstallMode(navigator, Boolean(window.__atlasInstallPrompt)),
      );
    };
    update();
    window.addEventListener(INSTALL_PROMPT_EVENT, update);
    return () => {
      window.removeEventListener(INSTALL_PROMPT_EVENT, update);
    };
  }, []);

  return mode;
}

/** Opens the browser's install box. Either answer is an answer: the card doesn't ask again for a while. */
export async function install(): Promise<void> {
  hideCard(window.localStorage);
  await runInstallPrompt().catch(() => undefined);
}
