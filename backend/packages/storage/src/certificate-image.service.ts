import type { TenantTx } from "@atlas/db";
import { confirmAssetUpload } from "./asset-reference.service";
import {
  findAssetReferenceById,
  findReadyCertificateImages,
  type CertificateImageRow,
} from "./asset-reference.repository";
import { getStorageProvider } from "./providers/storage-provider-factory";
import { createSignedUpload } from "./signed-upload";

export type { CertificateImageRow } from "./asset-reference.repository";

const CERTIFICATE_IMAGE_PURPOSE = "certificate.template";

/**
 * Pictures uploaded in the certificate designer: backgrounds, logos, seals and
 * signatures. They stay private to the academy (a signature is not a public
 * picture): the designer reads them signed in, and the renderer puts the bytes
 * into the finished certificate.
 */
export async function createCertificateImageUpload(
  tx: TenantTx,
  ctx: { tenantId: string },
  input: { fileName: string; contentType: string; sizeBytes: number },
) {
  return createSignedUpload(tx, ctx, {
    purpose: CERTIFICATE_IMAGE_PURPOSE,
    resourceType: "certificate_template",
    resourceId: ctx.tenantId,
    fileName: input.fileName,
    contentType: input.contentType,
    sizeBytes: input.sizeBytes,
    checksumSha256: null,
    visibility: "private",
  });
}

/** Checks the uploaded bytes against the declared type and makes the image usable. */
export async function confirmCertificateImageUpload(
  tx: TenantTx,
  ctx: { tenantId: string },
  input: { assetReferenceId: string },
) {
  const pending = await findAssetReferenceById(tx, input.assetReferenceId);
  if (!pending || pending.purpose !== CERTIFICATE_IMAGE_PURPOSE) {
    throw new Error("ASSET_REFERENCE_NOT_FOUND");
  }
  return confirmAssetUpload(tx, getStorageProvider(), ctx, input);
}

/** The confirmed certificate images of the current academy among `ids`. */
export async function listCertificateImages(
  tx: TenantTx,
  ids: readonly string[],
): Promise<CertificateImageRow[]> {
  return ids.length === 0 ? [] : findReadyCertificateImages(tx, ids);
}

/** The stored bytes. Object storage only: call it outside a transaction. */
export async function readCertificateImage(image: CertificateImageRow): Promise<Buffer | null> {
  return getStorageProvider().getObjectBody({ bucket: image.bucket, key: image.object_key });
}
