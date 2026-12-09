import { NextResponse } from "next/server";
import { createPublicRouteHandler } from "@atlas/api";
import { lookupTenantFromHost, resolveRequestHostFromHeaders } from "@atlas/tenancy";
import { withGlobalDb } from "@atlas/db/global-db";
import { withTenantTx } from "@atlas/db/with-tenant-tx";
import { readRuntimeBrandingProjection } from "@atlas/domain-branding";
import {
  readTenantDefaultTimezone,
  readTenantEmailChannel,
  readTenantSeoSettings,
} from "../../../../../server/tenant-settings/tenant-settings.service";
import { buildThemeCssVars, mapTenantThemeToSemanticPayload } from "@atlas/domain-branding";
import { resolveBrandingAssetUrl } from "@atlas/storage";
import { getLearnerBillingConfigRow } from "@atlas/domain-config/repositories/learner-billing.repository";
import { getCachedFxRates } from "@atlas/domain-config/services/fx.service";
import { TenantThemeTokensSchema } from "@atlas/domain-branding/schemas/theme";
import { z } from "zod";
import { routeMetadata } from "./route.metadata";

const bootstrapResponseSchema = z.object({
  data: z.object({
    tenantId: z.uuid().nullable(),
    tenantSlug: z.string().nullable(),
    tenantDomainId: z.uuid().nullable(),
    tenantState: z.enum(["ACTIVE", "PROVISIONING", "SUSPENDED", "ARCHIVED", "DELETED"]).nullable(),
    tenantDomainStatus: z
      .enum(["PENDING", "VERIFYING", "ACTIVE", "FAILED", "REMOVED", "ERROR"])
      .nullable(),
    publicName: z.string().nullable(),
    issuerName: z.string().nullable(),
    /**
     * The tenant's own support contact, so public screens (verify-email,
     * password reset) can offer a route to help without falling back to
     * another tenant's address. Already a public-facing contact by nature.
     */
    supportEmail: z.email().nullable(),
    logoLightUrl: z.url().nullable(),
    logoDarkUrl: z.url().nullable(),
    faviconUrl: z.url().nullable(),
    themeTokens: TenantThemeTokensSchema.nullable(),
    modeDefault: z.enum(["system", "light", "dark"]).nullable(),
    themeCssVars: z.record(z.string(), z.string()).nullable(),
    homeCurrency: z.string().nullable(),
    /** The academy time zone every date is shown in (QA review 1 M34). */
    timeZone: z.string().nullable(),
    fxBase: z.string().nullable(),
    fxRates: z.record(z.string(), z.number()).nullable(),
    /**
     * Settings › SEO, for the public pages' description and keywords (QA
     * review 1 M7). Saved before, but nothing on the site read them.
     */
    seoDescription: z.string().nullable(),
    seoKeywords: z.string().nullable(),
  }),
});

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = createPublicRouteHandler(routeMetadata, async ({ req, requestId }) => {
  const host = resolveRequestHostFromHeaders(req.headers);

  const tenant = await withGlobalDb(async (db) => lookupTenantFromHost({ host, requestId, db }));

  if (!tenant || tenant.tenantState === "DELETED") {
    return NextResponse.json(
      bootstrapResponseSchema.parse({
        data: {
          tenantId: null,
          tenantSlug: null,
          tenantDomainId: null,
          tenantState: null,
          tenantDomainStatus: null,
          publicName: null,
          issuerName: null,
          supportEmail: null,
          logoLightUrl: null,
          logoDarkUrl: null,
          faviconUrl: null,
          themeTokens: null,
          modeDefault: null,
          themeCssVars: null,
          homeCurrency: null,
          timeZone: null,
          fxBase: null,
          fxRates: null,
          seoDescription: null,
          seoKeywords: null,
        },
      }),
      { status: 200, headers: { "cache-control": "public, max-age=60" } },
    );
  }

  const {
    branding,
    supportEmail,
    logoLightUrl,
    logoDarkUrl,
    faviconUrl,
    homeCurrency,
    timeZone,
    fxBase,
    fxRates,
    seoDescription,
    seoKeywords,
  } = await withTenantTx(
    {
      tenantId: tenant.tenantId,
      requestId,
      allowAnonymousTenantRead: true,
    },
    async (tx) => {
      const projection = await readRuntimeBrandingProjection(tx);
      const [lightUrl, darkUrl, iconUrl, billingConfig, fx, support, zone, seo] = await Promise.all(
        [
          resolveBrandingAssetUrl(tx, { tenantId: tenant.tenantId }, projection.logoLightRefId),
          resolveBrandingAssetUrl(tx, { tenantId: tenant.tenantId }, projection.logoDarkRefId),
          resolveBrandingAssetUrl(tx, { tenantId: tenant.tenantId }, projection.faviconRefId),
          getLearnerBillingConfigRow(tx),
          getCachedFxRates(tx),
          readTenantEmailChannel(tx, "supportEmail"),
          readTenantDefaultTimezone(tx),
          readTenantSeoSettings(tx),
        ],
      );

      return {
        branding: projection,
        // An unconfigured channel reads as an empty string; publish null so
        // callers fall through to the platform address instead of `mailto:`.
        //
        // Validated here rather than only at the response boundary: this route
        // backs every page in the app, and the response schema requires a valid
        // address, so a single malformed value in operator-supplied tenant
        // config would otherwise 500 the entire tenant instead of degrading to
        // "no support address".
        supportEmail: z.email().safeParse(support.fromEmail.trim()).data ?? null,
        logoLightUrl: lightUrl,
        logoDarkUrl: darkUrl,
        faviconUrl: iconUrl,
        homeCurrency: billingConfig?.home_currency ?? null,
        timeZone: zone,
        fxBase: fx.data.base,
        fxRates: Object.keys(fx.data.rates).length > 0 ? fx.data.rates : null,
        seoDescription: seo.metaDescription.trim() || null,
        seoKeywords: seo.metaKeywords.trim() || null,
      };
    },
  );

  const parsedTheme = TenantThemeTokensSchema.safeParse(branding.themeTokens);
  const semantic = parsedTheme.success ? mapTenantThemeToSemanticPayload(parsedTheme.data) : null;

  const themeCssVars = semantic ? buildThemeCssVars(semantic) : null;

  const body = bootstrapResponseSchema.parse({
    data: {
      tenantId: tenant.tenantId,
      tenantSlug: tenant.tenantSlug,
      tenantDomainId: tenant.tenantDomainId,
      tenantState: tenant.tenantState,
      tenantDomainStatus: tenant.tenantDomainStatus,
      publicName: branding.publicName,
      issuerName: branding.issuerName,
      supportEmail,
      logoLightUrl,
      logoDarkUrl,
      faviconUrl,
      themeTokens: parsedTheme.success ? parsedTheme.data : null,
      modeDefault: semantic?.modeDefault ?? null,
      themeCssVars,
      homeCurrency,
      timeZone,
      fxBase,
      fxRates,
      seoDescription,
      seoKeywords,
    },
  });

  return NextResponse.json(body, {
    status: 200,
    headers: { "cache-control": "public, max-age=60" },
  });
});
