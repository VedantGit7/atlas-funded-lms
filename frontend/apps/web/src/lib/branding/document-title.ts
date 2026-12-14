/**
 * Browser tab / document title for tenant hosts.
 *
 * Tenant hosts must never fall back to the platform product name ("Atlas LMS").
 * Format is always "{TenantName} LMS". Trailing "Academy" / "LMS" on the public
 * name are stripped so we do not produce "FundedBeyond Academy LMS".
 */

export type TenantTitleSource = {
  tenantId?: string | null;
  publicName?: string | null;
  issuerName?: string | null;
  tenantSlug?: string | null;
};

const PLATFORM_DEFAULT_TITLE = "Atlas LMS";

function stripProductSuffix(name: string): string {
  return name.replace(/\s+(Academy|LMS)\s*$/i, "").trim() || name.trim();
}

function humanizeSlug(slug: string): string {
  return slug
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(" ");
}

/**
 * The academy's name as visitors should see it on its homepage tab: its
 * public name, else its certificate issuer name, else its address made
 * readable. Null on the platform host (QA review 1 M7).
 */
export function resolveAcademyName(source: TenantTitleSource): string | null {
  if (!source.tenantId) return null;
  const fromPublic = source.publicName?.trim();
  const fromIssuer = source.issuerName?.trim();
  const fromSlug = source.tenantSlug?.trim() ? humanizeSlug(source.tenantSlug.trim()) : "";
  return fromPublic || fromIssuer || fromSlug || null;
}

/**
 * Returns the tab title for the current host.
 * - Tenant host with a resolvable name → "{Name} LMS"
 * - Platform / unresolved → "Atlas LMS"
 */
export function resolveDocumentTitle(source: TenantTitleSource): string {
  if (!source.tenantId) {
    return PLATFORM_DEFAULT_TITLE;
  }

  const fromPublic = source.publicName?.trim();
  const fromIssuer = source.issuerName?.trim();
  const fromSlug = source.tenantSlug?.trim() ? humanizeSlug(source.tenantSlug.trim()) : "";

  const raw = fromPublic || fromIssuer || fromSlug;
  if (!raw) {
    // Tenant is known but branding names are empty — still avoid the platform title.
    return "Academy LMS";
  }

  return `${stripProductSuffix(raw)} LMS`;
}

/** The name under the home screen icon, where a phone shows about twelve letters. */
export function resolveAppShortName(source: TenantTitleSource): string {
  return stripProductSuffix(resolveAcademyName(source) ?? PLATFORM_DEFAULT_TITLE);
}

export function resolveDocumentDescription(source: TenantTitleSource): string {
  const title = resolveDocumentTitle(source);
  if (title === PLATFORM_DEFAULT_TITLE) {
    return "Atlas LMS application shell";
  }
  return `${title.replace(/\s+LMS$/i, "")} learning platform`;
}

/**
 * "FundedBeyond Academy Admin", never "FundedBeyond Academy Academy Admin"
 * when the academy's name already ends in "Academy" (QA review 1 m2).
 */
export function academyAreaLabel(publicName: string, area: "Admin" | "Studio"): string {
  const base = publicName.replace(/\s*\b(Academy|LMS)\s*$/i, "").trim();
  return base ? `${base} Academy ${area}` : `Academy ${area}`;
}

/** Admin shell home — brand mark / wordmark must always navigate here. */
export const ADMIN_DASHBOARD_HREF = "/admin" as const;
