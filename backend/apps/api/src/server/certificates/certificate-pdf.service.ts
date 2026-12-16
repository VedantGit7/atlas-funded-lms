/**
 * Certificate HTML → PDF via Playwright Chromium.
 *
 * Used only by the async certificate.issued outbox worker — never on the
 * synchronous issue request path. Playwright may be unavailable in some
 * deploy environments; callers should treat PLAYWRIGHT_UNAVAILABLE as a
 * soft failure and leave the HTML download fallback in place.
 */

import type { Page } from "playwright-core";
import {
  designDocumentToHtmlAsync,
  pageCssSize,
  sampleDataFromVariables,
} from "./certificate-design-to-html";
import {
  certificateDesignDocumentSchema,
  type CertificateDesignDocument,
  type CertificateDesignPage,
} from "./certificate-design-document";
import { issuedCertificateMergeData, type IssuedCertificateFields } from "./certificate-merge-data";

export class CertificatePdfUnavailableError extends Error {
  constructor(message = "PLAYWRIGHT_UNAVAILABLE") {
    super(message);
    this.name = "CertificatePdfUnavailableError";
  }
}

export type RenderCertificatePdfInput = {
  designSnapshotJson: unknown;
  mergeData?: Record<string, string>;
  verificationUrl?: string;
};

/** Merge data for an issued certificate's PDF; see issuedCertificateMergeData. */
export function certificatePdfMergeData(
  design: CertificateDesignDocument,
  certificate: IssuedCertificateFields,
  verificationUrl: string,
): Record<string, string> {
  return issuedCertificateMergeData(design, certificate, verificationUrl);
}

/**
 * Render a certificate design snapshot to a single-page PDF sized to the
 * design's page (e.g. 297×210 mm landscape).
 * Throws CertificatePdfUnavailableError when Playwright cannot be loaded or launched.
 */
export async function renderCertificatePdfBuffer(
  input: RenderCertificatePdfInput,
): Promise<Buffer> {
  const doc = certificateDesignDocumentSchema.parse(input.designSnapshotJson);
  const data = {
    ...sampleDataFromVariables(doc),
    ...(input.mergeData ?? {}),
  };

  const html = await designDocumentToHtmlAsync(doc, data, {
    watermark: false,
    ...(input.verificationUrl ? { verificationUrl: input.verificationUrl } : {}),
  });

  return htmlToPdfBuffer(html, doc.page);
}

export type CertificateArtifacts = { pdf: Buffer; png: Buffer };

/**
 * The PDF and a PNG image of the same certificate, from one browser session
 * (QA S1.12, review 2 C10: learners download both). The image is the
 * certificate page at twice its CSS size, sharp enough to post or print.
 */
export async function renderCertificateArtifacts(
  input: RenderCertificatePdfInput,
): Promise<CertificateArtifacts> {
  const doc = certificateDesignDocumentSchema.parse(input.designSnapshotJson);
  const data = {
    ...sampleDataFromVariables(doc),
    ...(input.mergeData ?? {}),
  };
  const html = await designDocumentToHtmlAsync(doc, data, {
    watermark: false,
    ...(input.verificationUrl ? { verificationUrl: input.verificationUrl } : {}),
  });
  return withChromiumPage(async (page) => {
    await loadCertificatePage(page, html);
    const pdf = Buffer.from(await page.pdf(certificatePdfOptions(doc.page)));
    const png = Buffer.from(
      await page.locator(".cert-page").first().screenshot({ type: "png", scale: "device" }),
    );
    return { pdf, png };
  }, 2);
}

/**
 * page.pdf options matching the HTML page box. Elements are absolutely
 * positioned against `.cert-page`, so margins must be zero or content shifts
 * and clips. The HTML's `@page` rule comes from the same `pageCssSize`, so
 * the two sizes cannot disagree. `landscape` is omitted because Chromium would
 * swap the explicit dimensions. `pageRanges` drops a spill-over blank page
 * caused by Chromium rounding the page size; `.cert-page` clips its overflow,
 * so page 1 always holds the whole certificate.
 */
function certificatePdfOptions(page: CertificateDesignPage): Parameters<Page["pdf"]>[0] {
  const { width, height } = pageCssSize(page);
  return {
    width,
    height,
    printBackground: true,
    margin: { top: "0", right: "0", bottom: "0", left: "0" },
    pageRanges: "1",
  };
}

/** Opens the certificate, with its fonts loaded and its text fitted to them. */
async function loadCertificatePage(page: Page, html: string): Promise<void> {
  await page.setContent(html, { waitUntil: "networkidle" });
  await page.evaluate("window.certificateReady");
}

async function htmlToPdfBuffer(html: string, designPage: CertificateDesignPage): Promise<Buffer> {
  return withChromiumPage(async (page) => {
    await loadCertificatePage(page, html);
    return Buffer.from(await page.pdf(certificatePdfOptions(designPage)));
  });
}

/** Runs `work` on a fresh headless Chromium page; no Chromium means PLAYWRIGHT_UNAVAILABLE. */
async function withChromiumPage<T>(
  work: (page: Page) => Promise<T>,
  deviceScaleFactor = 1,
): Promise<T> {
  try {
    const { chromium } = await import("playwright-core");
    const browser = await chromium.launch({
      headless: true,
      args: ["--no-sandbox", "--disable-setuid-sandbox"],
    });
    try {
      const page = await browser.newPage({ deviceScaleFactor });
      return await work(page);
    } finally {
      await browser.close().catch(() => undefined);
    }
  } catch (error) {
    if (error instanceof CertificatePdfUnavailableError) throw error;
    throw new CertificatePdfUnavailableError(
      error instanceof Error
        ? `PLAYWRIGHT_UNAVAILABLE: ${error.message}`
        : "PLAYWRIGHT_UNAVAILABLE",
    );
  }
}
