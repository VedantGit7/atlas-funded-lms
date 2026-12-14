"use client";

import { useEffect, useState } from "react";
import { InstallAppCard } from "./InstallAppCard";
import { hideCard, isCardHidden, showsCardUnasked } from "./install-platform";
import { INSTALL_STEPS_EVENT, isInstalled } from "./install-prompt";
import { install, useInstallMode } from "./useInstallMode";

/** The phone layout, where the bottom menu shows (ShellBottomNav). */
const PHONE = "(max-width: 767px)";

/** The install card, and what an installed academy needs. Loaded after the page. */
export function InstallApp({ pathname, appName }: { pathname: string; appName: string }) {
  const mode = useInstallMode();
  const [asked, setAsked] = useState(false);
  const [hidden, setHidden] = useState(true);

  useEffect(() => {
    setHidden(!window.matchMedia(PHONE).matches || isCardHidden(window.localStorage));
    const ask = () => {
      setAsked(true);
    };
    window.addEventListener(INSTALL_STEPS_EVENT, ask);
    return () => {
      window.removeEventListener(INSTALL_STEPS_EVENT, ask);
    };
    // Read again when the offer is used, also from the menu.
  }, [mode]);

  useEffect(() => {
    if ("serviceWorker" in navigator) {
      // Installing still works from the browser menu without it.
      navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" }).catch(() => undefined);
    }
  }, []);

  // The phone's status bar follows the app's light or dark mode.
  useEffect(() => {
    if (!isInstalled()) return;
    const meta = document.createElement("meta");
    meta.name = "theme-color";
    const update = () => {
      meta.content = getComputedStyle(document.body).backgroundColor;
    };
    update();
    document.head.append(meta);
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => {
      observer.disconnect();
      meta.remove();
    };
  }, []);

  if (mode === null || !(asked || (!hidden && showsCardUnasked(mode, pathname)))) return null;

  const close = () => {
    hideCard(window.localStorage);
    setHidden(true);
    setAsked(false);
  };
  return (
    <InstallAppCard
      mode={mode}
      appName={appName}
      takeFocus={asked}
      onInstall={() => {
        close();
        void install();
      }}
      onClose={close}
    />
  );
}
