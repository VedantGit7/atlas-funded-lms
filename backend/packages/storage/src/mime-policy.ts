import type { AssetPurpose } from "./schemas/storage-policy";

const BRANDING_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/svg+xml",
  "image/x-icon",
  "image/vnd.microsoft.icon",
]);

/**
 * Social platforms do not render SVG previews, and an OG image is always
 * public, so it is raster only (audit M8).
 */
const OG_IMAGE_MIME_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

const CERTIFICATE_FONT_MIME_TYPES = new Set(["font/ttf", "font/otf", "font/woff2"]);

const LESSON_ASSET_MIME_TYPES = new Set([
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
  "text/plain",
  "text/csv",
  "application/zip",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
]);

/**
 * A learner's answer to an upload question (S3.4c): documents, spreadsheets,
 * slides, images, text and ZIP. Never a type a browser runs (HTML, SVG) and
 * never video. Each question narrows this further.
 */
export const ATTEMPT_ANSWER_MIME_TYPES = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "text/csv",
  "text/plain",
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "application/zip",
]);

function isAllowedLessonAssetMimeType(contentType: string): boolean {
  if (contentType.startsWith("audio/")) {
    return true;
  }

  return LESSON_ASSET_MIME_TYPES.has(contentType);
}

export function assertAllowedMimeType(args: { purpose: AssetPurpose; contentType: string }): void {
  const contentType = args.contentType.toLowerCase();

  if (contentType.startsWith("video/")) {
    throw new Error("SELF_HOSTED_VIDEO_FORBIDDEN");
  }

  if (args.purpose === "branding.og-image") {
    if (!OG_IMAGE_MIME_TYPES.has(contentType)) {
      throw new Error("UNSUPPORTED_BRANDING_ASSET_TYPE");
    }
    return;
  }

  if (args.purpose === "branding.logo" || args.purpose === "branding.favicon") {
    if (!BRANDING_MIME_TYPES.has(contentType)) {
      throw new Error("UNSUPPORTED_BRANDING_ASSET_TYPE");
    }
    return;
  }

  if (args.purpose === "lesson.asset" || args.purpose === "lesson.attachment") {
    if (!isAllowedLessonAssetMimeType(contentType)) {
      throw new Error("UNSUPPORTED_LESSON_ASSET_TYPE");
    }
    return;
  }

  if (args.purpose === "lesson.thumbnail") {
    if (!BRANDING_MIME_TYPES.has(contentType)) {
      throw new Error("UNSUPPORTED_LESSON_THUMBNAIL_TYPE");
    }
    return;
  }

  if (args.purpose === "member.avatar") {
    if (contentType === "image/svg+xml" || !BRANDING_MIME_TYPES.has(contentType)) {
      throw new Error("UNSUPPORTED_AVATAR_TYPE");
    }
    return;
  }

  // A course image is shown on every course card and page: raster only, like
  // an OG image, so nothing a browser would run as a document.
  if (args.purpose === "course.cover") {
    if (!OG_IMAGE_MIME_TYPES.has(contentType)) {
      throw new Error("UNSUPPORTED_COURSE_COVER_TYPE");
    }
    return;
  }

  // Results wall proof: raster screenshots only, nothing a browser would run.
  if (args.purpose === "results.proof") {
    if (!OG_IMAGE_MIME_TYPES.has(contentType)) {
      throw new Error("UNSUPPORTED_RESULTS_PROOF_TYPE");
    }
    return;
  }

  if (args.purpose === "attempt.answer") {
    if (!ATTEMPT_ANSWER_MIME_TYPES.has(contentType)) {
      throw new Error("UNSUPPORTED_ATTEMPT_ANSWER_TYPE");
    }
    return;
  }

  if (args.purpose === "module.scorm") {
    if (contentType !== "application/zip" && contentType !== "application/x-zip-compressed") {
      throw new Error("UNSUPPORTED_SCORM_PACKAGE_TYPE");
    }
    return;
  }

  // Printed into certificates, so a picture only: never something that runs.
  if (args.purpose === "certificate.template") {
    if (!OG_IMAGE_MIME_TYPES.has(contentType)) {
      throw new Error("UNSUPPORTED_CERTIFICATE_IMAGE_TYPE");
    }
    return;
  }

  if (args.purpose === "certificate.font") {
    if (!CERTIFICATE_FONT_MIME_TYPES.has(contentType)) {
      throw new Error("UNSUPPORTED_CERTIFICATE_FONT_TYPE");
    }
    return;
  }

  if (args.purpose === "certificate.render") {
    if (contentType !== "application/pdf") {
      throw new Error("UNSUPPORTED_CERTIFICATE_RENDER_TYPE");
    }
    return;
  }

  if (args.purpose === "certificate.wallet") {
    if (contentType !== "application/vnd.apple.pkpass" && contentType !== "application/zip") {
      throw new Error("UNSUPPORTED_CERTIFICATE_WALLET_TYPE");
    }
    return;
  }

  if (args.purpose === "temp.upload") {
    if (contentType.startsWith("video/")) {
      throw new Error("SELF_HOSTED_VIDEO_FORBIDDEN");
    }
    return;
  }

  if (contentType.startsWith("video/")) {
    throw new Error("SELF_HOSTED_VIDEO_FORBIDDEN");
  }
}
