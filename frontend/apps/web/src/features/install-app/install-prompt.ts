/** Fired on the window when the browser's install offer arrives, is used or the app is installed. */
export const INSTALL_PROMPT_EVENT = "atlas:install-prompt";

/** Fired by the menu item when only the person can add the app, so the card shows the steps. */
export const INSTALL_STEPS_EVENT = "atlas:install-steps";

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<unknown>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

declare global {
  interface Window {
    __atlasInstallPrompt?: BeforeInstallPromptEvent | null;
    __atlasInstalled?: boolean;
  }
}

/** True inside the installed app, and right after installing it. */
export function isInstalled(): boolean {
  return (
    window.__atlasInstalled === true ||
    window.matchMedia("(display-mode: standalone)").matches ||
    // iPhones before display-mode support.
    ("standalone" in navigator && navigator.standalone === true)
  );
}

/** Opens the browser's install box. Each offer works once. */
export async function runInstallPrompt(): Promise<"accepted" | "dismissed"> {
  const offer = window.__atlasInstallPrompt;
  if (!offer) return "dismissed";
  window.__atlasInstallPrompt = null;
  await offer.prompt();
  const { outcome } = await offer.userChoice;
  window.dispatchEvent(new Event(INSTALL_PROMPT_EVENT));
  return outcome;
}
