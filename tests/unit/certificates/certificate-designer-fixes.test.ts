import { afterEach, describe, expect, it, vi } from "vitest";
import type { TenantTx } from "@atlas/db";
import { assertAllowedMimeType } from "@atlas/storage/mime-policy";
import { assertAllowedSize, CERTIFICATE_IMAGE_MAX_BYTES } from "@atlas/storage/size-policy";
import {
  certificateImageIds,
  certificateImagePath,
  withCertificateArtwork,
} from "../../../backend/apps/api/src/server/certificates/certificate-images";
import { designDocumentToHtml } from "../../../backend/apps/api/src/server/certificates/certificate-design-to-html";
import { issuedCertificateMergeData } from "../../../backend/apps/api/src/server/certificates/certificate-merge-data";
import {
  certificateDesignDocumentSchema,
  createEmptyDesignDocument,
  type CertificateDesignDocument,
} from "../../../backend/apps/api/src/server/certificates/certificate-design-document";
import {
  certificateVerificationUrl,
  resolveCertificateOrigin,
} from "../../../backend/apps/api/src/server/certificates/certificate-public-url";
import { designDocumentToHtml as previewDocumentToHtml } from "../../../frontend/apps/web/src/features/certificates/certificate-builder/render/design-to-html";
import { STARTER_TEMPLATES } from "../../../frontend/apps/web/src/features/certificates/certificate-builder/starter-templates";
import { createStudioStore } from "../../../frontend/apps/web/src/features/certificates/certificate-builder/studio-store";
import {
  backgroundWillBeCropped,
  certificateImageFileProblem,
} from "../../../frontend/apps/web/src/features/certificates/certificate-builder/upload-certificate-image";

const BACKGROUND_ID = "018f0000-0000-7000-8000-0000000000a1";
const LOGO_ID = "018f0000-0000-7000-8000-0000000000a2";

const box = { x: 10, y: 10, width: 200, height: 20, zIndex: 1 };
const text = {
  ...box,
  type: "text",
  fontFamily: "Arial",
  fontSize: 30,
  fontWeight: 400,
  color: "black",
  align: "center",
} as const;

function design(elements: unknown[], background?: unknown): CertificateDesignDocument {
  return certificateDesignDocumentSchema.parse({
    schemaVersion: 1,
    page: { width: 297, height: 210, unit: "mm", orientation: "landscape" },
    background: background ?? { type: "color", value: "white" },
    elements,
  });
}

function txWithHost(hostname: string | null): TenantTx {
  return {
    $queryRaw: () => Promise.resolve(hostname ? [{ hostname }] : []),
  } as unknown as TenantTx;
}

describe("the address in a certificate's QR code", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("is a full address on the academy's own domain", async () => {
    vi.stubEnv("CERTIFICATE_PUBLIC_BASE_URL", "https://platform.example.com");
    const origin = await resolveCertificateOrigin(txWithHost("Academy.example.com"), "t1");
    expect(certificateVerificationUrl(origin, "cred_1")).toBe(
      "https://academy.example.com/verify/cred_1",
    );
  });

  it("uses the platform's default for an academy without a domain", async () => {
    vi.stubEnv("CERTIFICATE_PUBLIC_BASE_URL", "");
    vi.stubEnv("PUBLIC_SITE_URL", "https://platform.example.com/");
    const origin = await resolveCertificateOrigin(txWithHost(null), "t1");
    expect(origin).toBe("https://platform.example.com");
  });
});

describe("text that changes from one certificate to the next", () => {
  const doc = design([
    { ...text, id: "name", text: "{{recipient_name}}", variableKey: "recipient_name" },
    { ...text, id: "line", text: "for {{course_title}}" },
    { ...text, id: "fixed", text: "Certificate" },
    { ...text, id: "off", text: "{{issue_date}}", autoFit: false },
  ]);

  it.each([
    ["PDF", designDocumentToHtml],
    ["preview", previewDocumentToHtml],
  ])("is marked to shrink in the %s, and fixed text is left alone", (_name, render) => {
    const html = render(doc, {});
    const fitted = [...html.matchAll(/data-element-id="(\w+)" data-type="text" data-fit/g)];
    expect(fitted.map((match) => match[1])).toEqual(["name", "line"]);
  });

  it("is fitted by the page itself only in the PDF: the preview allows no scripts", () => {
    expect(designDocumentToHtml(doc, {})).toContain("<script>");
    expect(previewDocumentToHtml(doc, {})).not.toContain("<script>");
  });
});

describe("the fields a design offers", () => {
  it("are only ones a certificate can fill in, from a blank page too", () => {
    const blank = STARTER_TEMPLATES.find((starter) => starter.id === "blank-canvas");
    for (const doc of [createEmptyDesignDocument(), blank?.document]) {
      expect(doc?.variables?.map((variable) => variable.key)).toEqual([
        "recipient_name",
        "course_title",
        "issue_date",
        "credential_id",
      ]);
    }
  });

  it("never print a made-up score in an older design", () => {
    const older = {
      ...design([{ ...text, id: "score", text: "{{score}}", variableKey: "score" }]),
      variables: [{ key: "score", label: "Score", sampleValue: "95" }],
    };
    const data = issuedCertificateMergeData(
      older,
      { recipient_name: "Priya Shah", course_title: null, credential_id: "cred_1" },
      "https://academy.example.com/verify/cred_1",
    );
    expect(designDocumentToHtml(older, data)).not.toContain(">95<");
  });
});

describe("pictures in a certificate", () => {
  const doc = design(
    [
      { ...box, id: "logo", type: "image", src: certificateImagePath(LOGO_ID) },
      { ...box, id: "again", type: "signature", imageSrc: certificateImagePath(LOGO_ID) },
      { ...box, id: "seal", type: "image", src: "/certificates/ornaments/seal.svg" },
      { ...box, id: "web", type: "image", src: "https://cdn.example.com/a.png" },
    ],
    { type: "image", value: certificateImagePath(BACKGROUND_ID) },
  );
  const images = [BACKGROUND_ID, LOGO_ID].map((id) => ({
    id,
    bucket: "b",
    object_key: id,
    content_type: "image/png",
  }));
  const artwork = { origin: "https://academy.example.com", images };

  it("finds each uploaded picture once", () => {
    expect(certificateImageIds(doc)).toEqual([BACKGROUND_ID, LOGO_ID]);
  });

  it("writes uploads into the page and completes site addresses", async () => {
    const result = await withCertificateArtwork(doc, artwork, (image) =>
      Promise.resolve(Buffer.from(image.id)),
    );
    const data = (id: string) => `data:image/png;base64,${Buffer.from(id).toString("base64")}`;
    expect(result.background.value).toBe(data(BACKGROUND_ID));
    expect(result.elements).toMatchObject([
      { src: data(LOGO_ID) },
      { imageSrc: data(LOGO_ID) },
      { src: "https://academy.example.com/certificates/ornaments/seal.svg" },
      { src: "https://cdn.example.com/a.png" },
    ]);
  });

  it("refuses to make a certificate without its artwork", async () => {
    await expect(withCertificateArtwork(doc, artwork, () => Promise.resolve(null))).rejects.toThrow(
      "CERTIFICATE_IMAGE_MISSING",
    );
  });
});

describe("uploading a certificate picture", () => {
  it("takes pictures up to 10 MB, and nothing a browser would run", () => {
    const purpose = "certificate.template" as const;
    const env = {
      STORAGE_MAX_BRANDING_ASSET_BYTES: 2_000_000,
      STORAGE_MAX_LESSON_ASSET_BYTES: 100_000_000,
    };
    expect(() => {
      assertAllowedMimeType({ purpose, contentType: "image/png" });
      assertAllowedSize({ purpose, sizeBytes: CERTIFICATE_IMAGE_MAX_BYTES, env });
    }).not.toThrow();
    expect(() => {
      assertAllowedMimeType({ purpose, contentType: "image/svg+xml" });
    }).toThrow("UNSUPPORTED_CERTIFICATE_IMAGE_TYPE");
    expect(() => {
      assertAllowedSize({ purpose, sizeBytes: CERTIFICATE_IMAGE_MAX_BYTES + 1, env });
    }).toThrow("ASSET_SIZE_LIMIT_EXCEEDED");
  });

  it("explains a file it can't use", () => {
    expect(certificateImageFileProblem({ type: "image/jpeg", size: 1000 })).toBeNull();
    expect(certificateImageFileProblem({ type: "application/pdf", size: 1000 })).toMatch(/PNG/);
    expect(
      certificateImageFileProblem({ type: "image/png", size: CERTIFICATE_IMAGE_MAX_BYTES + 1 }),
    ).toMatch(/10 MB/);
  });

  it("warns when the background is a different shape from the page", () => {
    const a4 = { width: 297, height: 210 };
    expect(backgroundWillBeCropped({ width: 3508, height: 2480 }, a4)).toBe(false);
    expect(backgroundWillBeCropped({ width: 1920, height: 1080 }, a4)).toBe(true);
  });

  it("places a picture in its own proportions, in the middle of the page", () => {
    const store = createStudioStore();
    store.addImage("/a.png", { width: 2000, height: 1000 });
    const { page, elements } = store.toDocument();
    const added = elements.find((element) => element.type === "image");
    if (!added) throw new Error("No picture was added");
    expect(added.width / added.height).toBeCloseTo(2);
    expect(added.width).toBeLessThanOrEqual(page.width / 3 + 0.001);
    expect(added.x + added.width / 2).toBeCloseTo(page.width / 2);
    expect(added.y + added.height / 2).toBeCloseTo(page.height / 2);
  });
});
