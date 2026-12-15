import { ClientApiError, clientApi } from "../../../lib/client-api";

/** The picture types a certificate accepts (the API checks them too). */
export const CERTIFICATE_IMAGE_ACCEPT = "image/png,image/jpeg,image/webp";
const CERTIFICATE_IMAGE_MAX_BYTES = 10 * 1024 * 1024;

export type UploadedCertificateImage = { src: string; width: number; height: number };

/** A message for a file a certificate can't use, or null when it's fine. */
export function certificateImageFileProblem(file: Pick<File, "type" | "size">): string | null {
  if (!CERTIFICATE_IMAGE_ACCEPT.split(",").includes(file.type)) {
    return "Use a PNG, JPG or WebP image.";
  }
  if (file.size === 0) return "This file is empty. Choose another image.";
  if (file.size > CERTIFICATE_IMAGE_MAX_BYTES) return "Use an image smaller than 10 MB.";
  return null;
}

async function readImageSize(file: File): Promise<{ width: number; height: number }> {
  const url = URL.createObjectURL(file);
  try {
    const image = new window.Image();
    image.src = url;
    await image.decode();
    return { width: image.naturalWidth, height: image.naturalHeight };
  } catch {
    throw new Error("This image can't be opened. Choose another image.");
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Uploads a picture for a certificate design: ask for an upload, send the file
 * to storage, then confirm, which checks the file. Returns the address the
 * design stores, and the picture's size in pixels.
 */
export async function uploadCertificateImage(file: File): Promise<UploadedCertificateImage> {
  const problem = certificateImageFileProblem(file);
  if (problem) throw new ClientApiError("VALIDATION_ERROR", 400, "client", problem);
  const size = await readImageSize(file);

  const signed = await clientApi.post<{
    data: {
      asset: { id: string };
      upload: { url: string; requiredHeaders: Record<string, string> };
    };
  }>(
    "/api/v1/certificate-images/upload",
    { fileName: file.name, contentType: file.type, sizeBytes: file.size },
    "certificate-image-upload",
    { silent: true },
  );
  const stored = await fetch(signed.data.upload.url, {
    method: "PUT",
    headers: signed.data.upload.requiredHeaders,
    body: file,
  });
  if (!stored.ok) throw new Error("The image couldn't be uploaded. Try again.");

  const confirmed = await clientApi.post<{ data: { src: string } }>(
    "/api/v1/certificate-images/confirm",
    { assetReferenceId: signed.data.asset.id },
    "certificate-image-confirm",
    { silent: true },
  );
  return { src: confirmed.data.src, ...size };
}

/** Whether filling a page with this picture trims more than about 2% off a side. */
export function backgroundWillBeCropped(
  image: { width: number; height: number },
  page: { width: number; height: number },
): boolean {
  const ratio = image.width / image.height / (page.width / page.height);
  return Math.abs(ratio - 1) > 0.02;
}
