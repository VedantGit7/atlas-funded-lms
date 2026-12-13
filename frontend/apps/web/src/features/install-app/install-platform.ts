/** How this device can put the academy on its home screen. */
export type InstallMode =
  /** The browser offers its own install box (Android, desktop Chrome and Edge). */
  | "prompt"
  /** iPhone and iPad: only the person can add it, from the Share menu. */
  | "ios-steps"
  /** An Android browser without the install box, or one that was just declined. */
  | "android-steps"
  /** Opened inside another app, which can't add anything to the home screen. */
  | "ios-in-app"
  | "android-in-app";

export type DeviceInfo = { userAgent: string; platform: string; maxTouchPoints: number };

const IN_APP = /Instagram|FBAN|FBAV|FB_IAB|Messenger|LinkedInApp|Snapchat|Twitter|Line\/|; wv\)/i;

export function detectInstallMode(device: DeviceInfo, hasPrompt: boolean): InstallMode | null {
  if (hasPrompt) return "prompt";
  const inApp = IN_APP.test(device.userAgent);
  // An iPad says it is a Mac; no Mac has a touch screen.
  const ios =
    /iPhone|iPad|iPod/.test(device.userAgent) ||
    (device.platform === "MacIntel" && device.maxTouchPoints > 1);
  if (ios) return inApp ? "ios-in-app" : "ios-steps";
  if (/Android/.test(device.userAgent)) return inApp ? "android-in-app" : "android-steps";
  return null;
}

/** Pages to browse. Never a lesson, a quiz, practice or a payment. */
const CARD_PAGES: ReadonlySet<string> = new Set([
  "/",
  "/courses",
  "/roadmap",
  "/progress",
  "/achievements",
]);

/** The card shows itself only where it has something to offer straight away. */
export function showsCardUnasked(mode: InstallMode | null, pathname: string): boolean {
  return mode !== null && mode !== "android-steps" && CARD_PAGES.has(pathname);
}

const HIDDEN_UNTIL_KEY = "atlas.install-card.hidden-until";
const HIDE_FOR_MS = 30 * 24 * 60 * 60 * 1000;

export function isCardHidden(storage: Pick<Storage, "getItem">, now = Date.now()): boolean {
  try {
    return Number(storage.getItem(HIDDEN_UNTIL_KEY) ?? 0) > now;
  } catch {
    // Storage is blocked: the choice couldn't be kept, so don't ask at all.
    return true;
  }
}

export function hideCard(storage: Pick<Storage, "setItem">, now = Date.now()): void {
  try {
    storage.setItem(HIDDEN_UNTIL_KEY, String(now + HIDE_FOR_MS));
  } catch {
    // Storage is blocked; isCardHidden keeps it away.
  }
}
