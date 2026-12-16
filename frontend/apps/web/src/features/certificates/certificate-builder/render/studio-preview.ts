import type { CertificateDesignDocument } from "@atlas/contracts/certificates/certificate-design-document";
import { CERTIFICATE_FIELDS } from "../../certificate-import/certificate-fields";
import { previewFontCss } from "../certificate-fonts-client";
import type { PreviewSample } from "../preview-samples";
import { designDocumentToHtmlAsync, sampleDataFromVariables } from "./design-to-html";
import { embedUploadedFiles, fitCertificateHtml } from "./fit-certificate-text";

/** For a design that carries no samples of its own. */
const SAMPLES = Object.fromEntries(
  CERTIFICATE_FIELDS.map(({ key, sampleValue }) => [key, sampleValue]),
);

const EXTREMES: Record<Exclude<PreviewSample, "sample">, Record<string, string>> = {
  short: { recipient_name: "Jo Li", course_title: "Risk" },
  long: {
    recipient_name: "Maximiliana Alexandrovna Featherstonehaugh-Montgomery",
    course_title:
      "Advanced Technical Analysis and Risk Management for Professional Futures and Options Traders",
  },
};

export function previewData(
  doc: CertificateDesignDocument,
  sample: PreviewSample,
): Record<string, string> {
  const data = { ...SAMPLES, ...sampleDataFromVariables(doc) };
  return sample === "sample" ? data : { ...data, ...EXTREMES[sample] };
}

/** The finished certificate as a page, made and fitted the way the PDF maker does it. */
export async function renderStudioPreview(
  doc: CertificateDesignDocument,
  sample: PreviewSample,
  options: { watermark: boolean; showBleedSafe: boolean },
): Promise<{ html: string; tooLong: string[] }> {
  const embedded = await embedUploadedFiles(doc);
  const html = await designDocumentToHtmlAsync(embedded, previewData(doc, sample), {
    ...options,
    fontCss: await previewFontCss(embedded),
  });
  const fitted = await fitCertificateHtml(html);
  const names = new Map(doc.elements.map((element) => [element.id, element.name ?? "Text"]));
  return { html: fitted.html, tooLong: fitted.tooLong.map((id) => names.get(id) ?? "Text") };
}
