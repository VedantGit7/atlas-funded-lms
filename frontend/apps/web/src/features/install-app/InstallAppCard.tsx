"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { Download, Ellipsis, EllipsisVertical, Share, SquarePlus, X } from "lucide-react";
import type { InstallMode } from "./install-platform";

type InstallAppCardProps = {
  mode: InstallMode;
  appName: string;
  /** Opened from the menu, so the reader's focus moves here. */
  takeFocus: boolean;
  onInstall: () => void;
  onClose: () => void;
};

const iconClass = "mx-0.5 inline h-4 w-4 align-text-bottom text-primary";

const STEPS: Record<Exclude<InstallMode, "prompt">, readonly ReactNode[]> = {
  "ios-steps": [
    <>
      Tap <Share className={iconClass} aria-hidden="true" /> <strong>Share</strong>. In Safari it
      can be under <Ellipsis className={iconClass} role="img" aria-label="the More button" />.
    </>,
    <>
      Scroll down and tap <SquarePlus className={iconClass} aria-hidden="true" />{" "}
      <strong>Add to Home Screen</strong>.
    </>,
    <>
      Tap <strong>Add</strong>.
    </>,
  ],
  "android-steps": [
    <>
      Tap <EllipsisVertical className={iconClass} aria-hidden="true" /> the browser&apos;s menu.
    </>,
    <>
      Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.
    </>,
  ],
  "ios-in-app": [
    <>
      Tap <Ellipsis className={iconClass} aria-hidden="true" /> the menu, then{" "}
      <strong>Open in browser</strong>.
    </>,
    <>
      In Safari, sign in and tap <strong>Install app</strong> in the menu.
    </>,
  ],
  "android-in-app": [
    <>
      Tap <EllipsisVertical className={iconClass} aria-hidden="true" /> the menu, then{" "}
      <strong>Open in Chrome</strong>.
    </>,
    <>
      In Chrome, sign in and tap <strong>Install app</strong> in the menu.
    </>,
  ],
};

const INTRO: Record<InstallMode, string> = {
  prompt: "Open your courses from your home screen, in full screen.",
  "ios-steps": "Add it to your home screen:",
  "android-steps": "Add it to your home screen:",
  "ios-in-app": "Apps can only be added from your browser:",
  "android-in-app": "Apps can only be added from your browser:",
};

/** The offer to add the academy to the home screen: a button where the browser allows one, else the steps. */
export function InstallAppCard({
  mode,
  appName,
  takeFocus,
  onInstall,
  onClose,
}: InstallAppCardProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (takeFocus) heading.current?.focus();
  }, [takeFocus]);

  return (
    <section
      aria-labelledby="install-app-title"
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
      className="fixed inset-x-3 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-40 rounded-xl border border-border bg-card p-4 text-card-foreground shadow-xl motion-safe:animate-[admin-slide-up_0.25s_cubic-bezier(0.16,1,0.3,1)] md:inset-x-auto md:bottom-6 md:right-6 md:w-96"
    >
      <div className="flex items-start gap-3">
        <img src="/app-icon/192" alt="" width={48} height={48} className="h-12 w-12 rounded-xl" />
        <div className="min-w-0 flex-1">
          <h2
            id="install-app-title"
            ref={heading}
            tabIndex={-1}
            className="text-base font-semibold leading-snug outline-none"
          >
            Install the {appName} app
          </h2>
          <p className="mt-0.5 text-sm text-muted-foreground">{INTRO[mode]}</p>
        </div>
        <button
          type="button"
          aria-label="Close"
          onClick={onClose}
          className="-mr-2 -mt-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      {mode === "prompt" ? (
        <button
          type="button"
          onClick={onInstall}
          className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90"
        >
          <Download className="h-4 w-4" aria-hidden="true" />
          Install
        </button>
      ) : (
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm leading-relaxed marker:text-muted-foreground">
          {STEPS[mode].map((step, index) => (
            <li key={index}>{step}</li>
          ))}
        </ol>
      )}
    </section>
  );
}
