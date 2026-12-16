import type { NextRequest } from "next/server";
import { z } from "zod";
import { listCertificateImages } from "@atlas/storage/certificate-image.service";
import { certificateImageNotFound } from "../../../../../server/certificates/certificate-images";
import { serveCertificateUpload } from "../../../../../server/certificates/certificate-upload-response";
import { routeMetadata } from "./route.metadata";

const paramsSchema = z.object({ id: z.uuid() });

/** A picture uploaded for this academy's certificate designs. */
export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const params = paramsSchema.safeParse(await context.params);
  return serveCertificateUpload({
    req,
    id: params.success ? params.data.id : null,
    metadata: routeMetadata,
    list: listCertificateImages,
    notFound: certificateImageNotFound,
  });
}

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
