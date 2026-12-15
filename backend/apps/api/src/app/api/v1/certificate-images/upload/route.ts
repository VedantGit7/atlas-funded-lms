import type { z } from "zod";
import { createTenantRoute } from "@atlas/api";
import { SignedUploadResponseSchema } from "@atlas/storage/schemas/asset-reference";
import { createCertificateImageUploadService } from "../../../../../server/certificates/certificate-images";
import {
  certificateImageUploadBodySchema,
  type CertificateImageUploadBody,
} from "../../../../../server/certificates/certificate-images.schemas";
import { routeMetadata } from "./route.metadata";

/** Starts uploading a picture for a certificate design. */
export const POST = createTenantRoute<
  CertificateImageUploadBody,
  z.output<typeof SignedUploadResponseSchema>
>({
  metadata: routeMetadata,
  body: certificateImageUploadBodySchema,
  output: SignedUploadResponseSchema,
  handler: async ({ tx, ctx, input }) => createCertificateImageUploadService(tx, ctx, input),
});
