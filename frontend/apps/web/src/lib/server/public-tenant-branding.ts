import { cache } from "react";
import { resolveAcademyName } from "../branding/document-title";
import { loadPublicBootstrap } from "./bootstrap";

export type PublicTenantBranding = {
  publicName: string | null;
  issuerName: string | null;
  themeTokens: unknown;
  logoLightUrl: string | null;
  logoDarkUrl: string | null;
  /**
   * The name to show when the academy hasn't published one: the issuer name,
   * then its address name ("fundedbeyond" → "Fundedbeyond"), the same name
   * the browser tab uses.
   */
  academyName?: string | null;
};

export const loadPublicTenantBranding = cache(
  async (_context: { tenantId: string; requestId: string }): Promise<PublicTenantBranding> => {
    const bootstrap = await loadPublicBootstrap();

    return {
      publicName: bootstrap.publicName,
      issuerName: bootstrap.issuerName,
      themeTokens: bootstrap.themeTokens,
      logoLightUrl: bootstrap.logoLightUrl,
      logoDarkUrl: bootstrap.logoDarkUrl,
      academyName: resolveAcademyName(bootstrap),
    };
  },
);
