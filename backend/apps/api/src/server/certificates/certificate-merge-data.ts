import type { CertificateDesignDocument } from "./certificate-design-document";
import { sampleDataFromVariables } from "./certificate-design-to-html";

const ISSUE_DATE_FORMAT = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

/** "18 July 2026": the way the starter designs and the Studio samples write it. */
export function formatCertificateIssueDate(issuedAt: Date | string): string {
  const date = issuedAt instanceof Date ? issuedAt : new Date(issuedAt);
  return Number.isNaN(date.getTime()) ? "" : ISSUE_DATE_FORMAT.format(date);
}

export type IssuedCertificateFields = {
  recipient_name: string | null;
  course_title: string | null;
  credential_id: string;
  issued_at?: Date | string | null;
};

/**
 * What an issued certificate prints: the design's sample values, overridden
 * by the learner's name, the course, the issue date, the credential id and
 * the full address of its verification page. An issued certificate never shows a sample name or
 * date (QA R2 C10, S1.12). The PDF worker, the backfill and the on-demand
 * download all use this, so every copy reads the same.
 */
export function issuedCertificateMergeData(
  design: CertificateDesignDocument,
  certificate: IssuedCertificateFields,
  verificationUrl: string,
): Record<string, string> {
  const data = sampleDataFromVariables(design);
  data["recipient_name"] = certificate.recipient_name ?? "";
  if (certificate.course_title) data["course_title"] = certificate.course_title;
  if (certificate.issued_at) data["issue_date"] = formatCertificateIssueDate(certificate.issued_at);
  // Designs used to offer a "Score" field, but a certificate has no score to
  // print: leave it empty rather than give every learner the sample's 95.
  if ("score" in data) data["score"] = "";
  data["credential_id"] = certificate.credential_id;
  data["verification_url"] = verificationUrl;
  return data;
}
