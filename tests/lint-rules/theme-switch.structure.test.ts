import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * One light/dark switch for every screen (owner, 10 Dec 2026).
 *
 * Two bugs kept dark mode on when the system theme was dark:
 *   1. The sign-in, verify-email, legal and landing pages kept their own
 *      localStorage flag, but their colours also follow the `.dark` class that
 *      ThemeInitScript puts on <html> from the system theme. Their switch could
 *      not remove that class, so the page stayed dark whichever way it was set.
 *   2. The app header switch saved only a cookie. Settings › Appearance re-applies
 *      the account's saved mode ("System" by default) when it opens, so it put a
 *      dark system theme back over the learner's choice.
 */

const webSrc = resolve(import.meta.dirname, "..", "..", "frontend", "apps", "web", "src");
const read = (relativePath: string) => readFileSync(join(webSrc, relativePath), "utf8");

describe("light/dark switch", () => {
  it("brand pages switch the shared .dark class and cookie, not their own flag", () => {
    const hook = read("components/theme/use-fba-theme.ts");
    expect(hook).toContain("setDocumentThemeMode");
    expect(hook).toContain("documentIsDark");
    expect(hook).not.toMatch(/localStorage\.(get|set)Item/);
  });

  it("the shared switch sets the class and the cookie ThemeInitScript reads", () => {
    const mode = read("components/theme/theme-mode.ts");
    expect(mode).toContain('classList.toggle("dark"');
    expect(mode).toContain("ATLAS_UI_MODE_COOKIE");
    expect(mode).toContain("/api/v1/me/preferences");
  });

  it("signed-in academy headers save the choice to the account", () => {
    for (const shell of [
      "components/shells/LearnerShellClient.tsx",
      "components/shells/admin/AdminShell.tsx",
      "components/shells/studio/StudioShell.tsx",
    ]) {
      expect(read(shell), shell).toMatch(/<ThemeModeToggle\s+saveToAccount\b/);
    }
  });
});
