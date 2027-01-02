import type { AssetPurpose } from "./schemas/storage-policy";
import type { StorageEnv } from "./schemas/storage-env";

/** The largest file a learner may upload as an answer (S3.4c); each question may set less. */
export const ATTEMPT_ANSWER_MAX_BYTES = 25 * 1024 * 1024;

/** A certificate picture: room for a full A4 page at 300 DPI, still light enough to print into a PDF. */
export const CERTIFICATE_IMAGE_MAX_BYTES = 10 * 1024 * 1024;

/** A certificate font: written whole into every page that uses it, so kept small. */
export const CERTIFICATE_FONT_MAX_BYTES = 2 * 1024 * 1024;

export function assertAllowedSize(args: {
  purpose: AssetPurpose;
  sizeBytes: number;
  env: Pick<StorageEnv, "STORAGE_MAX_BRANDING_ASSET_BYTES" | "STORAGE_MAX_LESSON_ASSET_BYTES">;
}): void {
  const max =
    args.purpose === "attempt.answer"
      ? Math.min(ATTEMPT_ANSWER_MAX_BYTES, args.env.STORAGE_MAX_LESSON_ASSET_BYTES)
      : args.purpose === "certificate.template"
        ? Math.min(CERTIFICATE_IMAGE_MAX_BYTES, args.env.STORAGE_MAX_LESSON_ASSET_BYTES)
        : args.purpose === "certificate.font"
          ? CERTIFICATE_FONT_MAX_BYTES
          : args.purpose === "branding.logo" ||
              args.purpose === "branding.favicon" ||
              args.purpose === "branding.og-image" ||
              args.purpose === "lesson.thumbnail" ||
              args.purpose === "member.avatar" ||
              args.purpose === "course.cover" ||
              args.purpose === "results.proof"
            ? args.env.STORAGE_MAX_BRANDING_ASSET_BYTES
            : args.env.STORAGE_MAX_LESSON_ASSET_BYTES;

  if (args.sizeBytes > max) {
    throw new Error("ASSET_SIZE_LIMIT_EXCEEDED");
  }
}
