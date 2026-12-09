/**
 * Our own team's sign-in emails, from the server's DEVELOPER_EMAILS setting
 * (comma or space separated, set in Coolify). Only these accounts see the
 * admin menu's Developer area (QA S2.3). Read at request time, so a redeploy
 * with a new list needs no rebuild. This hides menu entries only: the pages
 * themselves keep their own permission checks.
 */
export function developerEmails(): ReadonlySet<string> {
  const raw = process.env["DEVELOPER_EMAILS"] ?? "";
  return new Set(
    raw
      .split(/[\s,;]+/)
      .map((entry) => entry.trim().toLowerCase())
      .filter((entry) => entry.length > 0),
  );
}

export function isDeveloperEmail(email: string | null | undefined): boolean {
  const normalized = email?.trim().toLowerCase();
  if (!normalized) {
    return false;
  }
  return developerEmails().has(normalized);
}
