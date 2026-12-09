import { Readable } from "node:stream";
import type { ReadableStream as NodeReadableStream } from "node:stream/web";
import { createPublicRouteHandler } from "@atlas/api";
import { AtlasHttpError } from "@atlas/core/http/errors";
import { LocalFilesystemStorageProvider, parseStorageEnv } from "@atlas/storage";
import { createStorageProvider } from "@atlas/storage/providers/storage-provider-factory";
import { NextResponse } from "next/server";
import { z } from "zod";
import { routeMetadata } from "./route.metadata";

/**
 * Receives a browser upload signed by the local-fs storage provider: the
 * local stand-in for an R2 presigned PUT. Deployed environments must use R2
 * (deployment contract), so this answers 404 there. The token covers the
 * object's place, expiry, type, disposition and exact size, so the request
 * can store only what the API signed for, just as R2 enforces.
 */

const uploadQuerySchema = z.object({
  bucket: z.string().min(1),
  key: z.string().min(1),
  expires: z.coerce.number().int().positive(),
  size: z.coerce.number().int().min(1),
  token: z.string().min(1),
});

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function notEnabled(): AtlasHttpError {
  return new AtlasHttpError({
    code: "PERMISSION_DENIED",
    status: 404,
    message: "Local storage uploads are not enabled.",
  });
}

export const PUT = createPublicRouteHandler(routeMetadata, async ({ req }) => {
  const env = parseStorageEnv(process.env);
  if (env.STORAGE_PROVIDER !== "local-fs") throw notEnabled();
  const provider = createStorageProvider(env);
  if (!(provider instanceof LocalFilesystemStorageProvider)) throw notEnabled();

  const url = new URL(req.url);
  const query = uploadQuerySchema.parse({
    bucket: url.searchParams.get("bucket"),
    key: url.searchParams.get("key"),
    expires: url.searchParams.get("expires"),
    size: url.searchParams.get("size"),
    token: url.searchParams.get("token"),
  });
  const contentType = req.headers.get("content-type") ?? "";
  const contentDisposition = req.headers.get("content-disposition");

  const valid = provider.verifyUploadToken(
    {
      bucket: query.bucket,
      key: query.key,
      expiresAtMs: query.expires,
      contentType,
      contentDisposition,
      sizeBytes: query.size,
    },
    query.token,
  );
  if (!valid) {
    throw new AtlasHttpError({
      code: "PERMISSION_DENIED",
      status: 403,
      message: "Upload link is invalid or expired.",
    });
  }
  if (!req.body) {
    throw new AtlasHttpError({
      code: "VALIDATION_ERROR",
      status: 400,
      message: "The upload has no file in it.",
    });
  }

  try {
    await provider.putObjectStream({
      bucket: query.bucket,
      key: query.key,
      contentType,
      contentDisposition,
      // The stream is bounded to exactly the signed size.
      sizeBytes: query.size,
      body: Readable.fromWeb(req.body as NodeReadableStream<Uint8Array>),
      signal: req.signal,
    });
  } catch (error) {
    if (error instanceof Error && error.message === "STORAGE_STREAM_SIZE_MISMATCH") {
      throw new AtlasHttpError({
        code: "VALIDATION_ERROR",
        status: 400,
        message: "The file isn't the size this upload was signed for.",
      });
    }
    throw error;
  }

  return new NextResponse(null, { status: 200 });
});
