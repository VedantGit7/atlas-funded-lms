/**
 * Upload a rendered certificate PDF to object storage (R2 / local).
 * Mirrors storeReportArtifact: signed PUT for R2, putObject otherwise.
 */

import {
  buildTenantStorageKey,
  getStorageProvider,
  parseStorageEnv,
  type AssetPurpose,
} from "@atlas/storage";

const CERTIFICATE_RENDER_PURPOSE = "certificate.render" as AssetPurpose;

const PDF_FILE_NAME = "certificate.pdf";

/**
 * Where the PNG image of a certificate is kept: beside its PDF, so the stored
 * PDF key (`certificates.r2_object_key`) finds both (QA S1.12).
 */
export function certificateImageObjectKey(pdfObjectKey: string): string | null {
  return pdfObjectKey.endsWith(".pdf") ? `${pdfObjectKey.slice(0, -".pdf".length)}.png` : null;
}

export async function storeCertificatePdfArtifact(args: {
  tenantId: string;
  certificateId: string;
  content: Buffer;
}): Promise<{ objectKey: string }> {
  const objectKey = buildTenantStorageKey({
    tenantId: args.tenantId,
    purpose: CERTIFICATE_RENDER_PURPOSE,
    resourceId: args.certificateId,
    fileName: PDF_FILE_NAME,
  });
  await putArtifact({ objectKey, content: args.content, contentType: "application/pdf" });
  return { objectKey };
}

/** Stores the PNG image beside an already-stored PDF. */
export async function storeCertificateImageArtifact(args: {
  pdfObjectKey: string;
  content: Buffer;
}): Promise<{ objectKey: string }> {
  const objectKey = certificateImageObjectKey(args.pdfObjectKey);
  if (!objectKey) throw new Error("CERTIFICATE_IMAGE_KEY_UNKNOWN");
  await putArtifact({ objectKey, content: args.content, contentType: "image/png" });
  return { objectKey };
}

async function putArtifact(args: {
  objectKey: string;
  content: Buffer;
  contentType: string;
}): Promise<void> {
  const env = parseStorageEnv(process.env);
  const provider = getStorageProvider();
  const { objectKey, contentType } = args;
  const body = new Uint8Array(args.content);

  if (env.STORAGE_PROVIDER === "r2") {
    const upload = await provider.createSignedUploadUrl({
      bucket: env.R2_BUCKET_NAME,
      key: objectKey,
      contentType,
      sizeBytes: body.byteLength,
      expiresInSeconds: env.STORAGE_SIGNED_UPLOAD_TTL_SECONDS,
    });

    const response = await fetch(upload.url, {
      method: "PUT",
      body,
      headers: upload.requiredHeaders,
    });

    if (!response.ok) {
      throw new Error("CERTIFICATE_PDF_UPLOAD_FAILED");
    }
  } else {
    await provider.putObject({
      bucket: env.R2_BUCKET_NAME,
      key: objectKey,
      body: Buffer.from(body),
      contentType,
    });
  }
}

export async function loadCertificatePdfArtifact(objectKey: string): Promise<Buffer | null> {
  const env = parseStorageEnv(process.env);
  const provider = getStorageProvider();
  return provider.getObjectBody({
    bucket: env.R2_BUCKET_NAME,
    key: objectKey,
  });
}
