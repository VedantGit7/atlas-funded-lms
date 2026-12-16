import { z } from "zod";
import { mutationBodySchema } from "@atlas/membership/schemas/shared";

/**
 * Uploading a font for certificate designs: ask for an upload, send the file,
 * then confirm, which checks the bytes. The file name carries the font's name,
 * weight and style ("DM Sans-100..900-normal.ttf"), which the designer reads.
 */
export const certificateFontUploadBodySchema = mutationBodySchema({
  fileName: z.string().min(1).max(240),
  contentType: z.enum(["font/ttf", "font/otf", "font/woff2"]),
  sizeBytes: z.number().int().min(1),
}).strict();

export type CertificateFontUploadBody = z.output<typeof certificateFontUploadBodySchema>;

export const certificateFontConfirmBodySchema = mutationBodySchema({
  assetReferenceId: z.uuid(),
}).strict();

export type CertificateFontConfirmBody = z.output<typeof certificateFontConfirmBodySchema>;

export const certificateFontDtoSchema = z.object({
  id: z.uuid(),
  fileName: z.string(),
  /** What a design stores as the font's address. */
  src: z.string(),
});

export type CertificateFontDto = z.output<typeof certificateFontDtoSchema>;

export const certificateFontResponseSchema = z.object({ data: certificateFontDtoSchema });
export const certificateFontListResponseSchema = z.object({
  data: z.array(certificateFontDtoSchema),
});
