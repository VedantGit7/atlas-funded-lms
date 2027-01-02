import type { z } from "zod";
import { createTenantRoute, noBodySchema } from "@atlas/api";
import {
  LandingPagesResponseSchema,
  UpdateLandingPagesRequestSchema,
} from "@atlas/domain-branding/schemas/landing-pages";
import { getLandingPages, updateLandingPages } from "@atlas/domain-branding";
import { getRouteMetadata, putRouteMetadata } from "./route.metadata";

type LandingPagesResponse = z.output<typeof LandingPagesResponseSchema>;
type UpdateLandingPagesRequest = z.output<typeof UpdateLandingPagesRequestSchema>;

/** Admin › Branding › Landing pages: the academy's extra public pages at `/p/{slug}`. */
export const GET = createTenantRoute<Record<string, never>, LandingPagesResponse>({
  metadata: getRouteMetadata,
  input: noBodySchema,
  output: LandingPagesResponseSchema,
  handler: async ({ tx }) => ({ data: { pages: await getLandingPages(tx) } }),
});

export const PUT = createTenantRoute<UpdateLandingPagesRequest, LandingPagesResponse>({
  metadata: putRouteMetadata,
  body: UpdateLandingPagesRequestSchema,
  output: LandingPagesResponseSchema,
  handler: async ({ tx, input }) => ({ data: { pages: await updateLandingPages(tx, input) } }),
});
