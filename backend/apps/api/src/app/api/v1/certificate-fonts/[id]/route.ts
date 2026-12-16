import type { NextRequest } from "next/server";
import { z } from "zod";
import { listCertificateFonts } from "@atlas/storage/certificate-font.service";
import { certificateFontNotFound } from "../../../../../server/certificates/certificate-fonts";
import { serveCertificateUpload } from "../../../../../server/certificates/certificate-upload-response";
import { routeMetadata } from "./route.metadata";

const paramsSchema = z.object({ id: z.uuid() });

/** A font uploaded for this academy's certificate designs. */
export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  const params = paramsSchema.safeParse(await context.params);
  return serveCertificateUpload({
    req,
    id: params.success ? params.data.id : null,
    metadata: routeMetadata,
    list: listCertificateFonts,
    notFound: certificateFontNotFound,
  });
}

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
