import type { z } from "zod";
import { createTenantRoute, noBodySchema } from "@atlas/api";
import type { TenantTx } from "@atlas/db";
import {
  HomePageResponseSchema,
  UpdateHomePageRequestSchema,
} from "@atlas/domain-branding/schemas/home-page";
import { getHomePageContent, updateHomePageContent } from "@atlas/domain-branding";
import { diagnosticRepository } from "../../../../../server/diagnostics/diagnostic.repository";
import { getRouteMetadata, putRouteMetadata } from "./route.metadata";

type HomePageResponse = z.output<typeof HomePageResponseSchema>;
type UpdateHomePageRequest = z.output<typeof UpdateHomePageRequestSchema>;

/** The editor shows the built-in words visitors get, which depend on a published diagnostic. */
async function hasPublishedDiagnostic(tx: TenantTx, tenantId: string): Promise<boolean> {
  const diagnostic = await diagnosticRepository.findPublishedDiagnosticAssessment(tx, tenantId);
  return diagnostic !== null;
}

export const GET = createTenantRoute<Record<string, never>, HomePageResponse>({
  metadata: getRouteMetadata,
  input: noBodySchema,
  output: HomePageResponseSchema,
  handler: async ({ tx, ctx }) => {
    // One transaction, so one query at a time.
    const content = await getHomePageContent(tx);
    const diagnosticAvailable = await hasPublishedDiagnostic(tx, ctx.tenantId);
    return { data: { content, diagnosticAvailable } };
  },
});

export const PUT = createTenantRoute<UpdateHomePageRequest, HomePageResponse>({
  metadata: putRouteMetadata,
  body: UpdateHomePageRequestSchema,
  output: HomePageResponseSchema,
  handler: async ({ tx, ctx, input }) => {
    const content = await updateHomePageContent(tx, input);
    const diagnosticAvailable = await hasPublishedDiagnostic(tx, ctx.tenantId);
    return { data: { content, diagnosticAvailable } };
  },
});
