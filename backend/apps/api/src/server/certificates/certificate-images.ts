import type { TenantTx } from "@atlas/db";
import { auditWriter } from "@atlas/audit";
import { AtlasHttpError } from "@atlas/core/http/errors";
import {
  confirmCertificateImageUpload,
  createCertificateImageUpload,
  listCertificateImages,
  readCertificateImage,
  type CertificateImageRow,
} from "@atlas/storage/certificate-image.service";
import { listCertificateFonts } from "@atlas/storage/certificate-font.service";
import type { CertificateDesignDocument } from "./certificate-design-document";
import type {
  CertificateImageConfirmBody,
  CertificateImageUploadBody,
} from "./certificate-images.schemas";
import type { ServiceCtx } from "./certificate.types";

/** An uploaded picture, or an uploaded font. */
const UPLOAD_PATH =
  /^\/api\/v1\/certificate-(?:images|fonts)\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i;

/** What a design stores for an uploaded image: its address in the designer. */
export function certificateImagePath(assetReferenceId: string): string {
  return `/api/v1/certificate-images/${assetReferenceId}`;
}

function certificateImageId(src: string): string | null {
  return UPLOAD_PATH.exec(src)?.[1]?.toLowerCase() ?? null;
}

export function certificateImageNotFound(): AtlasHttpError {
  return new AtlasHttpError({
    code: "VALIDATION_ERROR",
    status: 404,
    message: "This image was not found. Choose the image again.",
  });
}

export async function createCertificateImageUploadService(
  tx: TenantTx,
  ctx: ServiceCtx,
  input: CertificateImageUploadBody,
) {
  return createCertificateImageUpload(tx, { tenantId: ctx.tenantId }, input);
}

export async function confirmCertificateImageService(
  tx: TenantTx,
  ctx: ServiceCtx,
  input: CertificateImageConfirmBody,
) {
  let confirmed: Awaited<ReturnType<typeof confirmCertificateImageUpload>>;
  try {
    confirmed = await confirmCertificateImageUpload(tx, { tenantId: ctx.tenantId }, input);
  } catch (error) {
    if (error instanceof Error && error.message === "ASSET_REFERENCE_NOT_FOUND") {
      throw certificateImageNotFound();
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
      action: "certificate_template.image_uploaded",
      target: { type: "certificate_image", id: confirmed.data.id },
      before: null,
      after: { contentType: confirmed.data.contentType, sizeBytes: confirmed.data.sizeBytes },
      reason: null,
      metadata: {},
    },
  );

  return {
    data: { assetReferenceId: confirmed.data.id, src: certificateImagePath(confirmed.data.id) },
  };
}

/** Everything the renderer needs to place a design's pictures, read in the transaction. */
export type CertificateArtwork = { origin: string | null; images: CertificateImageRow[] };

function mapImageSources(
  design: CertificateDesignDocument,
  map: (src: string) => string,
): CertificateDesignDocument {
  return {
    ...design,
    background:
      design.background.type === "image"
        ? { ...design.background, value: map(design.background.value) }
        : design.background,
    elements: design.elements.map((element) => {
      if (element.type === "image") return { ...element, src: map(element.src) };
      if (element.type === "signature" && element.imageSrc) {
        return { ...element, imageSrc: map(element.imageSrc) };
      }
      return element;
    }),
    ...(design.fonts
      ? { fonts: design.fonts.map((font) => ({ ...font, src: map(font.src) })) }
      : {}),
  };
}

/** The uploaded pictures and fonts a design uses, each once. */
export function certificateImageIds(design: CertificateDesignDocument): string[] {
  const ids = new Set<string>();
  mapImageSources(design, (src) => {
    const id = certificateImageId(src);
    if (id) ids.add(id);
    return src;
  });
  return [...ids];
}

export async function loadCertificateArtwork(
  tx: TenantTx,
  design: CertificateDesignDocument,
  origin: string | null,
): Promise<CertificateArtwork> {
  const ids = certificateImageIds(design);
  const fonts = design.fonts?.length ? await listCertificateFonts(tx, ids) : [];
  return { origin, images: [...(await listCertificateImages(tx, ids)), ...fonts] };
}

/**
 * The design with its uploaded pictures and fonts written in as data, and other
 * site-relative pictures given the academy's address. The PDF browser has no
 * page address and no session, so it could load neither.
 *
 * A missing upload is an error, not a blank: the finished PDF is kept, so a
 * certificate must never be stored without its artwork.
 */
export async function withCertificateArtwork(
  design: CertificateDesignDocument,
  artwork: CertificateArtwork,
  read: (image: CertificateImageRow) => Promise<Buffer | null> = readCertificateImage,
): Promise<CertificateDesignDocument> {
  const embedded = new Map<string, string>();
  for (const image of artwork.images) {
    const body = await read(image);
    if (body) {
      embedded.set(image.id, `data:${image.content_type};base64,${body.toString("base64")}`);
    }
  }
  return mapImageSources(design, (src) => {
    const id = certificateImageId(src);
    if (id) {
      const data = embedded.get(id);
      if (!data) throw new Error("CERTIFICATE_IMAGE_MISSING");
      return data;
    }
    const siteRelative = src.startsWith("/") && !src.startsWith("//");
    return siteRelative && artwork.origin ? `${artwork.origin}${src}` : src;
  });
}
