import type { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import { SignedUploadResponseSchema } from "@atlas/storage/schemas/asset-reference";
import { createCertificateFontUploadService } from "../../../../../server/certificates/certificate-fonts";
import {
  certificateFontUploadBodySchema,
  type CertificateFontUploadBody,
} from "../../../../../server/certificates/certificate-fonts.schemas";
import { routeMetadata } from "./route.metadata";

/** Starts uploading a font for certificate designs. */
export const POST = createTenantRoute<
  CertificateFontUploadBody,
  z.output<typeof SignedUploadResponseSchema>
>({
  metadata: routeMetadata,
  body: certificateFontUploadBodySchema,
  output: SignedUploadResponseSchema,
  handler: async ({ tx, ctx, input }) => createCertificateFontUploadService(tx, ctx, input),
});
