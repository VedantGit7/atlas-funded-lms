import type { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import { listCertificateFontsService } from "../../../../server/certificates/certificate-fonts";
import { certificateFontListResponseSchema } from "../../../../server/certificates/certificate-fonts.schemas";
import { routeMetadata } from "./route.metadata";

/** The fonts this academy has uploaded for its certificates. */
export const GET = createTenantRoute<
  Record<string, never>,
  z.output<typeof certificateFontListResponseSchema>
>({
  metadata: routeMetadata,
  output: certificateFontListResponseSchema,
  handler: async ({ tx }) => listCertificateFontsService(tx),
});
