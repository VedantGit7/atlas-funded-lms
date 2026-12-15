import type { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import { confirmCertificateImageService } from "../../../../../server/certificates/certificate-images";
import {
  certificateImageConfirmBodySchema,
  certificateImageConfirmResponseSchema,
  type CertificateImageConfirmBody,
} from "../../../../../server/certificates/certificate-images.schemas";
import { routeMetadata } from "./route.metadata";

/** Checks the uploaded picture and returns the address a design stores for it. */
export const POST = createTenantRoute<
  CertificateImageConfirmBody,
  z.output<typeof certificateImageConfirmResponseSchema>
>({
  metadata: routeMetadata,
  body: certificateImageConfirmBodySchema,
  output: certificateImageConfirmResponseSchema,
  handler: async ({ tx, ctx, input }) => confirmCertificateImageService(tx, ctx, input),
});
