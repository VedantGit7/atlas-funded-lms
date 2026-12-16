import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { withTenantTx } from "@atlas/db";

/**
 * Certificate designer fixes: a picture uploaded for a design ends up inside
 * the finished certificate, and the QR code carries the academy's whole
 * address, so scanning a printed certificate opens its verification page.
 */

// A fake bucket: what was "uploaded".
const bucket = vi.hoisted(() => ({ objects: new Map<string, Buffer>() }));
const rendered = vi.hoisted(() => ({ input: null as unknown }));
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(24),
]);

vi.mock("@atlas/storage/providers/storage-provider-factory", () => ({
  getStorageProvider: () => ({
    createSignedUploadUrl: (input: { key: string }) =>
      Promise.resolve({
        url: `https://acct.r2.cloudflarestorage.com/atlas-assets/${input.key}?upload`,
        method: "PUT",
        requiredHeaders: {},
        expiresAt: new Date(Date.now() + 60_000),
      }),
    headObject: ({ key }: { key: string }) => {
      const body = bucket.objects.get(key);
      const contentType = key.includes("/fonts/") ? "font/woff2" : "image/png";
      return Promise.resolve(
        body ? { contentType, sizeBytes: body.length, checksumSha256: null } : null,
      );
    },
    getObjectBody: ({ key }: { key: string }) => Promise.resolve(bucket.objects.get(key) ?? null),
    putObject: () => Promise.resolve(),
    deleteObject: () => Promise.resolve(),
  }),
}));

vi.mock(
  "../../../backend/apps/api/src/server/certificates/certificate-pdf.service",
  async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()),
    renderCertificateArtifacts: (input: unknown) => {
      rendered.input = input;
      return Promise.resolve({ pdf: Buffer.from("%PDF-"), png: PNG });
    },
  }),
);

vi.mock("../../../backend/apps/api/src/server/certificates/certificate-pdf-store", () => ({
  storeCertificatePdfArtifact: () => Promise.resolve({ objectKey: "certificates/c.pdf" }),
  storeCertificateImageArtifact: () => Promise.resolve({ objectKey: "certificates/c.png" }),
  loadCertificatePdfArtifact: () => Promise.resolve(null),
}));

import { listCertificateImages } from "@atlas/storage/certificate-image.service";
import { listCertificateFonts } from "@atlas/storage/certificate-font.service";
import {
  confirmCertificateFontService,
  createCertificateFontUploadService,
  listCertificateFontsService,
} from "../../../backend/apps/api/src/server/certificates/certificate-fonts";
import type { CertificateDesignFont } from "../../../backend/apps/api/src/server/certificates/certificate-design-document";
import {
  confirmCertificateImageService,
  createCertificateImageUploadService,
} from "../../../backend/apps/api/src/server/certificates/certificate-images";
import {
  createCertificateTemplate,
  getCertificateDownload,
  issueCertificate,
  publishCertificateTemplate,
} from "../../../backend/apps/api/src/server/certificates/certificate.service";
import { processCertificateIssuedPdf } from "../../../backend/apps/api/src/server/certificates/certificate.worker";
import { publishAssessmentForTests } from "../../../backend/apps/api/src/server/assessments/assessments.service";
import {
  adminCtx,
  authoringTenantTx,
  createCertificateFixture,
  type CertificateFixture,
} from "../../fixtures/certificate-fixture";

const describeWithDb =
  process.env["DATABASE_URL"] && process.env["PLATFORM_DATABASE_URL"] ? describe : describe.skip;

async function uploadImage(fixture: CertificateFixture, body = PNG) {
  const admin = adminCtx(fixture, "req_cert_image");
  const signed = await withTenantTx(authoringTenantTx(fixture), (tx) =>
    createCertificateImageUploadService(tx, admin, {
      fileName: "background.png",
      contentType: "image/png",
      sizeBytes: body.length,
    }),
  );
  bucket.objects.set(signed.data.asset.key, body);
  return signed.data.asset.id;
}

async function confirmImage(fixture: CertificateFixture, assetReferenceId: string) {
  const confirmed = await withTenantTx(authoringTenantTx(fixture), (tx) =>
    confirmCertificateImageService(tx, adminCtx(fixture, "req_cert_image"), { assetReferenceId }),
  );
  return confirmed.data.src;
}

const WOFF2 = Buffer.concat([Buffer.from("wOF2"), Buffer.alloc(40)]);

async function uploadFont(fixture: CertificateFixture, body = WOFF2) {
  const signed = await withTenantTx(authoringTenantTx(fixture), (tx) =>
    createCertificateFontUploadService(tx, adminCtx(fixture, "req_cert_font"), {
      fileName: "Great Vibes-400-normal.woff2",
      contentType: "font/woff2",
      sizeBytes: body.length,
    }),
  );
  bucket.objects.set(signed.data.asset.key, body);
  return signed.data.asset.id;
}

async function confirmFont(fixture: CertificateFixture, assetReferenceId: string) {
  const confirmed = await withTenantTx(authoringTenantTx(fixture), (tx) =>
    confirmCertificateFontService(tx, adminCtx(fixture, "req_cert_font"), { assetReferenceId }),
  );
  return confirmed.data;
}

async function issueWithBackground(
  fixture: CertificateFixture,
  background: string,
  fonts?: CertificateDesignFont[],
) {
  const admin = adminCtx(fixture, "req_cert_image_issue");
  return withTenantTx(authoringTenantTx(fixture), async (tx) => {
    await publishAssessmentForTests(tx, fixture.assessmentId);
    const created = await createCertificateTemplate(tx, admin, {
      key: `artwork-${randomUUID().slice(0, 8)}`,
      name: "Artwork",
      templateJson: {
        schemaVersion: 1,
        page: { width: 297, height: 210, unit: "mm", orientation: "landscape" },
        background: { type: "image", value: background },
        elements: [
          {
            id: "qr",
            type: "qr",
            valueSource: "verification_url",
            x: 244,
            y: 157,
            width: 28,
            height: 28,
            zIndex: 1,
          },
          ...(fonts ?? []).map((font, index) => ({
            id: `text-${String(index)}`,
            type: "text" as const,
            x: 20,
            y: 20,
            width: 100,
            height: 20,
            zIndex: 2,
            text: "Name",
            fontFamily: `"${font.family}", Arial`,
            fontSize: 20,
            fontWeight: 400,
            color: "#000000",
            align: "left" as const,
          })),
        ],
        ...(fonts ? { fonts } : {}),
      },
    });
    await publishCertificateTemplate(tx, admin, created.data.id, {});
    return issueCertificate(
      tx,
      admin,
      {
        templateId: created.data.id,
        recipientMembershipId: fixture.learnerMembershipId,
        source: { type: "assessment", id: fixture.assessmentId },
      },
      `issue-${randomUUID()}`,
    );
  });
}

describeWithDb("pictures and the QR code on an issued certificate", () => {
  beforeEach(() => {
    bucket.objects.clear();
    rendered.input = null;
    vi.stubEnv("CERTIFICATE_PDF_WORKER", "true");
    vi.stubEnv("CERTIFICATE_PUBLIC_BASE_URL", "https://academy.example.com");
  });
  afterAll(() => {
    vi.unstubAllEnvs();
  });

  it("prints the uploaded background and a full verification address", async () => {
    const fixture = await createCertificateFixture();
    const src = await confirmImage(fixture, await uploadImage(fixture));
    const issued = await issueWithBackground(fixture, src);

    await processCertificateIssuedPdf({
      tenantId: fixture.tenantId,
      certificateId: issued.data.id,
      requestId: "req_cert_image_pdf",
    });

    const background = `data:image/png;base64,${PNG.toString("base64")}`;
    expect(rendered.input).toMatchObject({
      designSnapshotJson: { background: { type: "image", value: background } },
      verificationUrl: `https://academy.example.com/verify/${issued.data.credentialId}`,
    });

    // The copy made on the spot, while there is no stored PDF, carries it too.
    const download = await withTenantTx(authoringTenantTx(fixture), (tx) =>
      getCertificateDownload(tx, adminCtx(fixture, "req_cert_image_dl"), issued.data.id),
    );
    expect(download.body).toContain(background);
  });

  it("keeps a picture inside its own academy, and out of use until it's checked", async () => {
    const fixture = await createCertificateFixture();
    const other = await createCertificateFixture();
    const id = await uploadImage(fixture);
    const find = (who: CertificateFixture) =>
      withTenantTx(authoringTenantTx(who), (tx) => listCertificateImages(tx, [id]));

    expect(await find(fixture)).toHaveLength(0);
    await expect(confirmImage(other, id)).rejects.toMatchObject({ status: 404 });
    await confirmImage(fixture, id);
    expect(await find(fixture)).toHaveLength(1);
    expect(await find(other)).toHaveLength(0);
  });

  it("refuses a file that isn't the picture it claims to be", async () => {
    const fixture = await createCertificateFixture();
    const id = await uploadImage(fixture, Buffer.from("<html><script></script></html>"));
    await expect(confirmImage(fixture, id)).rejects.toThrow();
  });

  it("prints with an uploaded font, which stays inside its own academy", async () => {
    const fixture = await createCertificateFixture();
    const other = await createCertificateFixture();
    const id = await uploadFont(fixture);
    await expect(confirmFont(other, id)).rejects.toMatchObject({ status: 404 });
    const font = await confirmFont(fixture, id);
    expect(font).toMatchObject({ fileName: "Great Vibes-400-normal.woff2" });

    const list = (who: CertificateFixture) =>
      withTenantTx(authoringTenantTx(who), (tx) => listCertificateFontsService(tx));
    expect((await list(fixture)).data).toEqual([font]);
    expect((await list(other)).data).toEqual([]);
    expect(
      await withTenantTx(authoringTenantTx(other), (tx) => listCertificateFonts(tx, [id])),
    ).toEqual([]);

    const background = await confirmImage(fixture, await uploadImage(fixture));
    const issued = await issueWithBackground(fixture, background, [
      { family: "Great Vibes", weight: "400", style: "normal", src: font.src },
    ]);
    const download = await withTenantTx(authoringTenantTx(fixture), (tx) =>
      getCertificateDownload(tx, adminCtx(fixture, "req_cert_font_dl"), issued.data.id),
    );
    expect(download.body).toContain('@font-face{font-family:"Great Vibes"');
    expect(download.body).toContain(`data:font/woff2;base64,${WOFF2.toString("base64")}`);
  });

  it("refuses a file that isn't a font", async () => {
    const fixture = await createCertificateFixture();
    const id = await uploadFont(fixture, Buffer.from("<html><script></script></html>"));
    await expect(confirmFont(fixture, id)).rejects.toThrow();
  });
});
