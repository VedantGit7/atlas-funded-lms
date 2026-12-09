import type { TenantTx } from "@atlas/db";
import type { RuntimeBrandingRow } from "../repositories/types";

type PublishedBrandingSnapshot = {
  public_name?: string | null;
  logo_light_ref_id?: string | null;
  logo_dark_ref_id?: string | null;
  favicon_ref_id?: string | null;
  issuer_name?: string | null;
  public_landing_copy_json?: Record<string, unknown> | null;
};

type PublishedThemeSnapshot = {
  tokens_json?: RuntimeBrandingRow["tokens_json"];
};

type VersionRow<T> = { version: number; snapshot_json: T | null };

function text(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

/**
 * What learners and visitors see: the academy's last *published* branding and
 * theme. Each publish stores a snapshot (`tenant_branding_version`,
 * `tenant_theme_version`), so editing a draft afterwards (which marks the
 * working row DRAFT) no longer takes the name, logo, favicon and colours off
 * the live site, certificates and emails until the next publish. Academies
 * published before snapshots existed fall back to the working row while it is
 * marked PUBLISHED.
 */
export async function readRuntimeBrandingProjection(tx: TenantTx) {
  const [brandingVersions, themeVersions] = await Promise.all([
    tx.$queryRaw<Array<VersionRow<PublishedBrandingSnapshot>>>`
      SELECT version, snapshot_json
      FROM tenant_branding_version
      WHERE tenant_id = app.current_tenant_id()
      ORDER BY version DESC
      LIMIT 1
    `,
    tx.$queryRaw<Array<VersionRow<PublishedThemeSnapshot>>>`
      SELECT version, snapshot_json
      FROM tenant_theme_version
      WHERE tenant_id = app.current_tenant_id()
      ORDER BY version DESC
      LIMIT 1
    `,
  ]);
  const brandingSnapshot = brandingVersions[0];
  const themeSnapshot = themeVersions[0];

  if (brandingSnapshot?.snapshot_json) {
    const branding = brandingSnapshot.snapshot_json;
    const copy = branding.public_landing_copy_json;
    return {
      publicName: text(branding.public_name),
      logoLightRefId: text(branding.logo_light_ref_id),
      logoDarkRefId: text(branding.logo_dark_ref_id),
      faviconRefId: text(branding.favicon_ref_id),
      issuerName: text(branding.issuer_name),
      publicLandingCopy: copy && typeof copy === "object" ? copy : null,
      themeTokens: themeSnapshot?.snapshot_json?.tokens_json ?? null,
      brandingVersion: brandingSnapshot.version,
      themeVersion: themeSnapshot?.version ?? 0,
    };
  }

  const rows = await tx.$queryRaw<RuntimeBrandingRow[]>`
    SELECT
      tb.public_name,
      tb.logo_light_ref_id,
      tb.logo_dark_ref_id,
      tb.favicon_ref_id,
      tb.issuer_name,
      tb.public_landing_copy_json,
      tt.tokens_json,
      tb.version AS branding_version,
      tt.version AS theme_version
    FROM tenant_branding tb
    LEFT JOIN tenant_theme tt
      ON tt.tenant_id = tb.tenant_id
    WHERE tb.tenant_id = app.current_tenant_id()
      AND tb.status = 'PUBLISHED'
      AND (tt.status = 'PUBLISHED' OR tt.status IS NULL)
    LIMIT 1
  `;

  const row = rows[0];

  if (!row) {
    return {
      publicName: null,
      logoLightRefId: null,
      logoDarkRefId: null,
      faviconRefId: null,
      issuerName: null,
      publicLandingCopy: null,
      themeTokens: null,
      brandingVersion: 0,
      themeVersion: 0,
    };
  }

  return {
    publicName: row.public_name,
    logoLightRefId: row.logo_light_ref_id,
    logoDarkRefId: row.logo_dark_ref_id,
    faviconRefId: row.favicon_ref_id,
    issuerName: row.issuer_name,
    publicLandingCopy: row.public_landing_copy_json,
    themeTokens: row.tokens_json,
    brandingVersion: row.branding_version,
    themeVersion: row.theme_version,
  };
}
