import type { TenantTx } from "@atlas/db";
import { confirmAssetUpload } from "./asset-reference.service";
import {
  findAssetReferenceById,
  findReadyCertificateFonts,
  type CertificateFontRow,
} from "./asset-reference.repository";
import { getStorageProvider } from "./providers/storage-provider-factory";
import { createSignedUpload } from "./signed-upload";

export type { CertificateFontRow } from "./asset-reference.repository";

const CERTIFICATE_FONT_PURPOSE = "certificate.font";

/**
 * Fonts an academy uploads for its certificates. Private, since a bought font
 * must not be downloadable by anyone: the designer reads it signed in, and the
 * renderer writes it into the finished certificate.
 */
export async function createCertificateFontUpload(
  tx: TenantTx,
  ctx: { tenantId: string },
  input: { fileName: string; contentType: string; sizeBytes: number },
) {
  return createSignedUpload(tx, ctx, {
    purpose: CERTIFICATE_FONT_PURPOSE,
    resourceType: "certificate_template",
    resourceId: ctx.tenantId,
    fileName: input.fileName,
    contentType: input.contentType,
    sizeBytes: input.sizeBytes,
    checksumSha256: null,
    visibility: "private",
  });
}

/** Checks the uploaded bytes are a font of the declared type and makes it usable. */
export async function confirmCertificateFontUpload(
  tx: TenantTx,
  ctx: { tenantId: string },
  input: { assetReferenceId: string },
) {
  const pending = await findAssetReferenceById(tx, input.assetReferenceId);
  if (!pending || pending.purpose !== CERTIFICATE_FONT_PURPOSE) {
    throw new Error("ASSET_REFERENCE_NOT_FOUND");
  }
  return confirmAssetUpload(tx, getStorageProvider(), ctx, input);
}

/** The confirmed fonts of the current academy among `ids`; every one without `ids`. */
export async function listCertificateFonts(
  tx: TenantTx,
  ids?: readonly string[],
): Promise<CertificateFontRow[]> {
  return ids?.length === 0 ? [] : findReadyCertificateFonts(tx, ids ?? null);
}
