import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { LocalFilesystemStorageProvider } from "@atlas/storage/providers/local-filesystem-storage-provider";
import type { StorageEnv } from "@atlas/storage/schemas/storage-env";
import type * as StorageModule from "@atlas/storage";

/**
 * The local-fs provider's browser upload (owner, 9 Dec: uploading a logo
 * locally failed with "Failed to fetch" because uploads were signed to a
 * placeholder host). A signed PUT stores the file; anything other than what
 * was signed is refused before it is stored.
 */

const state = vi.hoisted(() => ({ provider: null as unknown, providerName: "local-fs" }));
vi.mock("@atlas/api", () => ({
  createPublicRouteHandler: (_metadata: unknown, handler: unknown) => handler,
}));
vi.mock("@atlas/storage", async (importOriginal) => ({
  ...(await importOriginal<typeof StorageModule>()),
  parseStorageEnv: () => ({ STORAGE_PROVIDER: state.providerName }),
}));
vi.mock("@atlas/storage/providers/storage-provider-factory", () => ({
  createStorageProvider: () => state.provider,
}));

import { PUT } from "../../../backend/apps/api/src/app/api/v1/storage/local/upload/route";
const put = PUT as unknown as (ctx: { req: Request }) => Promise<Response>;

let root: string;
let provider: LocalFilesystemStorageProvider;

beforeAll(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "atlas-upload-"));
  provider = new LocalFilesystemStorageProvider({
    STORAGE_PROVIDER: "local-fs",
    STORAGE_LOCAL_ROOT: root,
    STORAGE_LOCAL_DOWNLOAD_BASE_PATH: "/api/v1/storage/local/download",
    STORAGE_LOCAL_PUBLIC_ORIGIN: "http://academy.localhost:3100",
    STORAGE_LOCAL_SIGNING_SECRET: "test-local-storage-secret",
    R2_BUCKET_NAME: "atlas-assets",
    STORAGE_SIGNED_UPLOAD_TTL_SECONDS: 300,
    STORAGE_SIGNED_DOWNLOAD_TTL_SECONDS: 300,
    STORAGE_MAX_BRANDING_ASSET_BYTES: 2_000_000,
    STORAGE_MAX_LESSON_ASSET_BYTES: 100_000_000,
  } as StorageEnv);
  state.provider = provider;
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

const KEY = "tenants/t1/branding/logos/logo.png";
const FILE = Buffer.from("not-really-a-png");

async function signed(sizeBytes = FILE.length) {
  return provider.createSignedUploadUrl({
    bucket: "atlas-assets",
    key: KEY,
    contentType: "image/png",
    sizeBytes,
    expiresInSeconds: 300,
  });
}

function request(url: string, headers: Record<string, string>, body: Buffer) {
  return new Request(url, { method: "PUT", headers, body: new Uint8Array(body) });
}

describe("local storage upload route", () => {
  it("stores a file sent to its signed upload link", async () => {
    const upload = await signed();
    const response = await put({ req: request(upload.url, upload.requiredHeaders, FILE) });
    expect(response.status).toBe(200);
    expect(await readFile(path.join(root, "atlas-assets", KEY), "utf8")).toBe("not-really-a-png");
    expect(await provider.headObject({ bucket: "atlas-assets", key: KEY })).toMatchObject({
      contentType: "image/png",
      sizeBytes: FILE.length,
    });
  });

  it("refuses a different type, a forged link or the wrong size", async () => {
    const upload = await signed();
    await expect(
      put({ req: request(upload.url, { "content-type": "text/html" }, FILE) }),
    ).rejects.toMatchObject({ status: 403 });

    const forged = new URL(upload.url);
    forged.searchParams.set("key", "tenants/t2/branding/logos/logo.png");
    await expect(
      put({ req: request(forged.toString(), upload.requiredHeaders, FILE) }),
    ).rejects.toMatchObject({ status: 403 });

    const short = await signed(FILE.length + 5);
    await expect(
      put({ req: request(short.url, short.requiredHeaders, FILE) }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it("is switched off unless storage is local", async () => {
    state.providerName = "r2";
    const upload = await signed();
    await expect(
      put({ req: request(upload.url, upload.requiredHeaders, FILE) }),
    ).rejects.toMatchObject({ status: 404 });
    state.providerName = "local-fs";
  });
});
