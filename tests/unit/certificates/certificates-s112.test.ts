import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * QA S1.12 (review 2 C10, H24; review 1 M52): an issued certificate prints the
 * learner's name, the course and the date it was issued, never the design's
 * samples; it downloads as a PDF or an image; the Studio gallery offers
 * starter designs that render the same in the PDF worker.
 */

const { mockLoadArtifact } = vi.hoisted(() => ({ mockLoadArtifact: vi.fn() }));

vi.mock(
  "../../../backend/apps/api/src/server/certificates/certificate-pdf-store",
  async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()),
    loadCertificatePdfArtifact: (...args: unknown[]) => mockLoadArtifact(...args),
  }),
);

const { formatCertificateIssueDate, issuedCertificateMergeData } =
  await import("../../../backend/apps/api/src/server/certificates/certificate-merge-data");
const { designDocumentToHtml } =
  await import("../../../backend/apps/api/src/server/certificates/certificate-design-to-html");
const { certificateImageObjectKey } =
  await import("../../../backend/apps/api/src/server/certificates/certificate-pdf-store");
const { materializeCertificateDownload } =
  await import("../../../backend/apps/api/src/server/certificates/certificate.service");
const { certificateDesignDocumentSchema } =
  await import("../../../frontend/packages/contracts/src/certificates/certificate-design-document");
const { STARTER_TEMPLATES, getGalleryStarters, starterDocument } =
  await import("../../../frontend/apps/web/src/features/certificates/certificate-builder/starter-templates");

const design = certificateDesignDocumentSchema.parse({
  schemaVersion: 1,
  page: { width: 297, height: 210, unit: "mm", orientation: "landscape" },
  background: { type: "color", value: "#ffffff" },
  variables: [
    { key: "recipient_name", label: "Recipient name", sampleValue: "Alex Morgan" },
    { key: "course_title", label: "Course title", sampleValue: "Sample course" },
    { key: "issue_date", label: "Issue date", sampleValue: "18 July 2026" },
  ],
  elements: [
    {
      id: "name",
      type: "text",
      x: 10,
      y: 10,
      width: 200,
      height: 20,
      zIndex: 1,
      text: "{{recipient_name}}",
      fontFamily: "Arial",
      fontSize: 30,
      fontWeight: 700,
      color: "#000",
      align: "center",
      variableKey: "recipient_name",
    },
    {
      id: "date",
      type: "text",
      x: 10,
      y: 40,
      width: 200,
      height: 10,
      zIndex: 2,
      text: "Issued {{issue_date}}",
      fontFamily: "Arial",
      fontSize: 14,
      fontWeight: 400,
      color: "#000",
      align: "center",
    },
  ],
});

describe("what an issued certificate prints", () => {
  it("prints the learner's score where the design has a Score field (plan #15)", () => {
    const scored = certificateDesignDocumentSchema.parse({
      ...design,
      variables: [...design.variables, { key: "score", label: "Score", sampleValue: "95" }],
      elements: [
        ...design.elements,
        {
          id: "score",
          type: "text",
          x: 10,
          y: 60,
          width: 200,
          height: 10,
          zIndex: 3,
          text: "Score: {{score}}",
          fontFamily: "Arial",
          fontSize: 14,
          fontWeight: 400,
          color: "#000",
          align: "center",
        },
      ],
    });
    const withScore = issuedCertificateMergeData(
      scored,
      { recipient_name: "Priya Shah", credential_id: "CERT-3", metadata_json: { score: 85 } },
      "https://academy.example.com/verify/CERT-3",
    );
    expect(designDocumentToHtml(scored, withScore)).toContain("Score: 85%");
    const without = issuedCertificateMergeData(
      scored,
      { recipient_name: "Priya Shah", credential_id: "CERT-4", metadata_json: {} },
      "https://academy.example.com/verify/CERT-4",
    );
    expect(designDocumentToHtml(scored, without)).not.toContain("Score: 95");
  });

  it("fills in the learner, the course and the issue date", () => {
    const data = issuedCertificateMergeData(
      design,
      {
        recipient_name: "Priya Shah",
        course_title: "Risk Management",
        credential_id: "CERT-1",
        issued_at: new Date("2026-12-08T10:00:00Z"),
      },
      "https://academy.example.com/verify/CERT-1",
    );
    expect(data).toMatchObject({
      recipient_name: "Priya Shah",
      course_title: "Risk Management",
      issue_date: "8 December 2026",
      credential_id: "CERT-1",
      verification_url: "https://academy.example.com/verify/CERT-1",
    });
    const html = designDocumentToHtml(design, data);
    expect(html).toContain("Priya Shah");
    expect(html).toContain("Issued 8 December 2026");
    expect(html).not.toContain("18 July 2026");
  });

  it("never prints the sample name, even when the name is missing", () => {
    const data = issuedCertificateMergeData(
      design,
      {
        recipient_name: null,
        course_title: null,
        credential_id: "CERT-2",
      },
      "https://academy.example.com/verify/CERT-1",
    );
    expect(designDocumentToHtml(design, data)).not.toContain("Alex Morgan");
  });

  it("writes dates the way the designs do", () => {
    expect(formatCertificateIssueDate("2026-01-05T23:30:00Z")).toBe("5 January 2026");
    expect(formatCertificateIssueDate("not a date")).toBe("");
  });
});

describe("downloading the certificate as an image", () => {
  const plan = {
    baseName: "certificate-CERT-3",
    r2ObjectKey: "tenants/t1/certificates/c1/certificate.pdf",
    html: null,
  };

  beforeEach(() => {
    mockLoadArtifact.mockReset();
  });

  it("serves the PNG stored beside the PDF", async () => {
    expect(certificateImageObjectKey(plan.r2ObjectKey)).toBe(
      "tenants/t1/certificates/c1/certificate.png",
    );
    mockLoadArtifact.mockResolvedValue(Buffer.from("png"));
    const download = await materializeCertificateDownload(plan, "image");
    expect(mockLoadArtifact).toHaveBeenCalledWith("tenants/t1/certificates/c1/certificate.png");
    expect(download).toMatchObject({
      filename: "certificate-CERT-3.png",
      contentType: "image/png",
      fromStorage: true,
    });
  });

  it("says the image isn't ready yet when there is none", async () => {
    mockLoadArtifact.mockResolvedValue(null);
    await expect(materializeCertificateDownload(plan, "image")).rejects.toMatchObject({
      status: 409,
    });
    await expect(
      materializeCertificateDownload({ ...plan, r2ObjectKey: null }, "image"),
    ).rejects.toMatchObject({ status: 409 });
  });
});

describe("starter designs in the Studio gallery (H24)", () => {
  // The PDF worker has Liberation fonts, metric twins of these two.
  const RENDERABLE_FONTS = ['"Times New Roman", Times, serif', "Arial, Helvetica, sans-serif"];

  it("offers designs beyond the blank canvas", () => {
    expect(getGalleryStarters("all").length).toBeGreaterThanOrEqual(4);
    expect(getGalleryStarters("completion").map((starter) => starter.id)).toContain(
      "classic-completion",
    );
  });

  it("are valid designs that print the name, course, date and a verification code", () => {
    for (const starter of STARTER_TEMPLATES.filter((s) => s.id !== "blank-canvas")) {
      const document = certificateDesignDocumentSchema.parse(starter.document);
      const texts = document.elements.flatMap((element) =>
        element.type === "text" ? [element.text] : [],
      );
      expect(texts, starter.id).toEqual(
        expect.arrayContaining(["{{recipient_name}}", "{{course_title}}", "{{issue_date}}"]),
      );
      expect(
        document.elements.some((element) => element.type === "qr"),
        starter.id,
      ).toBe(true);
      for (const element of document.elements) {
        if (element.type === "text")
          expect(RENDERABLE_FONTS, starter.id).toContain(element.fontFamily);
        expect(element.x + element.width, `${starter.id}/${element.id}`).toBeLessThanOrEqual(297);
        expect(element.y + element.height, `${starter.id}/${element.id}`).toBeLessThanOrEqual(210);
      }
    }
  });

  it("carry the academy's own name once opened", () => {
    const starter = STARTER_TEMPLATES.find((s) => s.id === "classic-completion");
    if (!starter) throw new Error("classic-completion starter missing");
    const opened = starterDocument(starter, "Northwind Trading School");
    const texts = opened.elements.flatMap((element) =>
      element.type === "text" ? [element.text] : [],
    );
    expect(texts).toContain("Northwind Trading School");
    expect(texts.join(" ")).not.toContain("academy_name");
    // The catalogue entry itself is left as it was.
    expect(JSON.stringify(starter.document)).toContain("{{academy_name}}");
  });
});
