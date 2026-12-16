import type { TenantTx } from "@atlas/db";
import { auditWriter } from "@atlas/audit";
import { AtlasHttpError } from "@atlas/core/http/errors";
import {
  confirmCertificateFontUpload,
  createCertificateFontUpload,
  listCertificateFonts,
} from "@atlas/storage/certificate-font.service";
import type {
  CertificateFontConfirmBody,
  CertificateFontDto,
  CertificateFontUploadBody,
} from "./certificate-fonts.schemas";
import type { ServiceCtx } from "./certificate.types";

function fontDto(id: string, fileName: string): CertificateFontDto {
  return { id, fileName, src: `/api/v1/certificate-fonts/${id}` };
}

export function certificateFontNotFound(): AtlasHttpError {
  return new AtlasHttpError({
    code: "VALIDATION_ERROR",
    status: 404,
    message: "This font was not found. Upload the font again.",
  });
}

export async function listCertificateFontsService(tx: TenantTx) {
  const fonts = await listCertificateFonts(tx);
  return { data: fonts.map((font) => fontDto(font.id, font.file_name)) };
}

export async function createCertificateFontUploadService(
  tx: TenantTx,
  ctx: ServiceCtx,
  input: CertificateFontUploadBody,
) {
  return createCertificateFontUpload(tx, { tenantId: ctx.tenantId }, input);
}

export async function confirmCertificateFontService(
  tx: TenantTx,
  ctx: ServiceCtx,
  input: CertificateFontConfirmBody,
) {
  let confirmed: Awaited<ReturnType<typeof confirmCertificateFontUpload>>;
  try {
    confirmed = await confirmCertificateFontUpload(tx, { tenantId: ctx.tenantId }, input);
  } catch (error) {
    if (error instanceof Error && error.message === "ASSET_REFERENCE_NOT_FOUND") {
      throw certificateFontNotFound();
    }
    throw error;
  }

  await auditWriter.write(
    tx,
    {
      tenantId: ctx.tenantId,
      actorMembershipId: ctx.actorMembershipId,
      platformPrincipalId: null,
      requestId: ctx.requestId,
    },
    {
      action: "certificate_template.font_uploaded",
      target: { type: "certificate_font", id: confirmed.data.id },
      before: null,
      after: {
        fileName: confirmed.data.fileName,
        contentType: confirmed.data.contentType,
        sizeBytes: confirmed.data.sizeBytes,
      },
      reason: null,
      metadata: {},
    },
  );

  return { data: fontDto(confirmed.data.id, confirmed.data.fileName) };
}
