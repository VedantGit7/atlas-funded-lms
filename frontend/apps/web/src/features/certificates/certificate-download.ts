"use client";

/**
 * Download an issued certificate as its PDF or PNG image (QA S1.12, review 2
 * C10). Fetched first, so "not ready yet" shows as a message instead of
 * saving an error page as the certificate.
 */
export type CertificateDownloadFormat = "pdf" | "image";

export function certificateDownloadPath(certificateId: string, format: CertificateDownloadFormat) {
  const base = `/api/v1/certificates/${encodeURIComponent(certificateId)}/download`;
  return format === "image" ? `${base}?format=image` : base;
}

/** The filename the server sent, else a plain one. */
function filenameFrom(response: Response, format: CertificateDownloadFormat): string {
  const header = response.headers.get("content-disposition") ?? "";
  const match = /filename="([^"]+)"/.exec(header);
  return match?.[1] ?? (format === "image" ? "certificate.png" : "certificate.pdf");
}

/** Resolves when the file is saved; rejects with a message to show otherwise. */
export async function downloadCertificate(
  certificateId: string,
  format: CertificateDownloadFormat,
): Promise<void> {
  const response = await fetch(certificateDownloadPath(certificateId, format), {
    credentials: "same-origin",
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as {
      error?: { message?: string };
    } | null;
    throw new Error(body?.error?.message ?? "The certificate didn't download. Try again.");
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filenameFrom(response, format);
  anchor.click();
  URL.revokeObjectURL(url);
}
