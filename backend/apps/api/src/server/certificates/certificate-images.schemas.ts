import { z } from "zod";
import { mutationBodySchema } from "@atlas/membership/schemas/shared";

/**
 * Uploading a picture for a certificate design: ask for an upload, send the
 * file, then confirm, which checks the bytes and returns the picture's address.
 */
export const certificateImageUploadBodySchema = mutationBodySchema({
  fileName: z.string().min(1).max(240),
  contentType: z.enum(["image/png", "image/jpeg", "image/webp"]),
  sizeBytes: z.number().int().min(1),
}).strict();

export type CertificateImageUploadBody = z.output<typeof certificateImageUploadBodySchema>;

export const certificateImageConfirmBodySchema = mutationBodySchema({
  assetReferenceId: z.uuid(),
}).strict();

export type CertificateImageConfirmBody = z.output<typeof certificateImageConfirmBodySchema>;

export const certificateImageConfirmResponseSchema = z.object({
  data: z.object({
    assetReferenceId: z.uuid(),
    /** What the design stores as the picture's address. */
    src: z.string(),
  }),
});
