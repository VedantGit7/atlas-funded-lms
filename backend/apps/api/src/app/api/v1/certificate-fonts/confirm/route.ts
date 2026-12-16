import type { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import { confirmCertificateFontService } from "../../../../../server/certificates/certificate-fonts";
import {
  certificateFontConfirmBodySchema,
  certificateFontResponseSchema,
  type CertificateFontConfirmBody,
} from "../../../../../server/certificates/certificate-fonts.schemas";
import { routeMetadata } from "./route.metadata";

/** Checks the uploaded font and returns the address a design stores for it. */
export const POST = createTenantRoute<
  CertificateFontConfirmBody,
  z.output<typeof certificateFontResponseSchema>
>({
  metadata: routeMetadata,
  body: certificateFontConfirmBodySchema,
  output: certificateFontResponseSchema,
  handler: async ({ tx, ctx, input }) => confirmCertificateFontService(tx, ctx, input),
});
