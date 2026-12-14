"use client";

import { Download } from "lucide-react";
import { INSTALL_STEPS_EVENT } from "./install-prompt";
import { install, useInstallMode } from "./useInstallMode";

/** "Install app" in the menu: the browser's install box, or the card with the steps. */
export function InstallMenuItem({ onNavigate }: { onNavigate: () => void }) {
  const mode = useInstallMode();
  if (mode === null) return null;

  return (
    <button
      type="button"
      onClick={() => {
        onNavigate();
        if (mode === "prompt") void install();
        else window.dispatchEvent(new Event(INSTALL_STEPS_EVENT));
      }}
      className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
    >
      <Download className="h-[18px] w-[18px]" strokeWidth={2} aria-hidden="true" />
      Install app
    </button>
  );
}
