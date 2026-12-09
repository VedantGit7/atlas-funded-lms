import type { z } from "zod";
import { createTenantRoute, noBodySchema } from "@atlas/api";
import {
  BrandingResponseSchema,
  UpdateTenantBrandingRequestSchema,
} from "@atlas/domain-branding/schemas/branding";
import { readTenantBranding, updateTenantBrandingDraft } from "@atlas/domain-branding";
import type { TenantTx } from "@atlas/db";
import { resolveBrandingAssetUrl } from "@atlas/storage";
import { routeMetadata, putRouteMetadata } from "./route.metadata";

type BrandingResponse = z.output<typeof BrandingResponseSchema>;
type UpdateTenantBrandingRequest = z.output<typeof UpdateTenantBrandingRequestSchema>;

/** Adds the image URLs so the editor shows the uploaded logo, not just initials. */
async function withImageUrls(
  tx: TenantTx,
  tenantId: string,
  response: BrandingResponse,
): Promise<BrandingResponse> {
  const { logoLight, logoDark, favicon } = response.data;
  const [logoLightUrl, logoDarkUrl, faviconUrl] = await Promise.all(
    [logoLight, logoDark, favicon].map((asset) =>
      resolveBrandingAssetUrl(tx, { tenantId }, asset?.storageRefId ?? null).catch(() => null),
    ),
  );
  return {
    data: {
      ...response.data,
      logoLightUrl: logoLightUrl ?? null,
      logoDarkUrl: logoDarkUrl ?? null,
      faviconUrl: faviconUrl ?? null,
    },
  };
}

export const GET = createTenantRoute<Record<string, never>, BrandingResponse>({
  metadata: routeMetadata,
  input: noBodySchema,
  output: BrandingResponseSchema,
  handler: async ({ tx, ctx }) => withImageUrls(tx, ctx.tenantId, await readTenantBranding(tx)),
});

export const PUT = createTenantRoute<UpdateTenantBrandingRequest, BrandingResponse>({
  metadata: putRouteMetadata,
  body: UpdateTenantBrandingRequestSchema,
  output: BrandingResponseSchema,
  handler: async ({ tx, ctx, input }) =>
    withImageUrls(tx, ctx.tenantId, await updateTenantBrandingDraft(tx, input)),
});
