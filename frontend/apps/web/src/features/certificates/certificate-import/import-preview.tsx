"use client";

import { AlertTriangle, Check, Loader2 } from "lucide-react";
import type { CertificateDesignDocument } from "@atlas/contracts/certificates/certificate-design-document";
import { CertificatePreviewFrame } from "../certificate-builder/certificate-preview-frame";
import { certificateDesignProblems } from "../certificate-builder/design-problems";
import { PREVIEW_SAMPLES, type PreviewSample } from "../certificate-builder/preview-samples";
import { formatPageSize, pagePixelSize } from "../certificate-builder/studio-units";

export type ImportView = "file" | PreviewSample;

export type ImportPreviewResult = {
  design: CertificateDesignDocument;
  html: string;
  tooLong: string[];
};

const VIEWS: ReadonlyArray<{ id: ImportView; label: string }> = [
  { id: "file", label: "Your file" },
  ...PREVIEW_SAMPLES,
];

const pageButtonClassName =
  "rounded-md px-2 py-1 font-medium text-[var(--admin-primary)] hover:underline focus-visible:outline-2 focus-visible:outline-[var(--admin-primary)] disabled:opacity-40";

/** The file as it was, and the certificate it becomes, with what to fix. */
export function ImportPreview({
  view,
  onView,
  original,
  result,
  pageSize,
  updating,
  trimmed,
  unknownTags,
  pageNumber,
  pageCount,
  onPage,
  disabled,
}: {
  view: ImportView;
  onView: (view: ImportView) => void;
  original: string | null;
  result: ImportPreviewResult | null;
  pageSize: { width: number; height: number };
  updating: boolean;
  /** The new artwork has a different shape from the page. */
  trimmed: boolean;
  /** Tags nobody has said the meaning of, so they print as they are. */
  unknownTags: readonly string[];
  pageNumber: number;
  pageCount: number;
  onPage: (page: number) => void;
  disabled: boolean;
}) {
  const problems = result
    ? [
        ...unknownTags.map((tag) => `${tag} will be printed as it is. Choose what it should be.`),
        ...certificateDesignProblems(result.design),
        ...result.tooLong.map((name) => `“${name}” is too long for its space here.`),
      ]
    : [];
  return (
    <div className="flex min-w-0 flex-col gap-3 bg-[var(--admin-surface-low)] p-4 lg:min-h-0 lg:overflow-y-auto">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Preview"
          className="flex flex-wrap gap-1 rounded-lg bg-[var(--admin-surface-high)] p-1"
        >
          {VIEWS.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={view === option.id}
              onClick={() => {
                onView(option.id);
              }}
              className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-[var(--admin-primary)] ${
                view === option.id
                  ? "bg-[var(--admin-surface)] text-[var(--admin-on-surface)] shadow-sm"
                  : "text-[var(--admin-on-surface-variant)] hover:text-[var(--admin-on-surface)]"
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
        {pageCount > 1 ? (
          <div className="flex items-center gap-2 text-sm text-[var(--admin-on-surface-variant)]">
            <button
              type="button"
              disabled={disabled || pageNumber === 1}
              onClick={() => {
                onPage(pageNumber - 1);
              }}
              className={pageButtonClassName}
            >
              Previous
            </button>
            <span>
              Page {pageNumber} of {pageCount}
            </span>
            <button
              type="button"
              disabled={disabled || pageNumber === pageCount}
              onClick={() => {
                onPage(pageNumber + 1);
              }}
              className={pageButtonClassName}
            >
              Next
            </button>
          </div>
        ) : null}
      </div>

      <div className="relative border border-[var(--admin-border)] bg-[var(--admin-surface)] shadow-sm">
        {view === "file" && original ? (
          <img src={original} alt="Your file as you made it" className="block w-full" />
        ) : view !== "file" && result ? (
          <CertificatePreviewFrame
            title="The finished certificate"
            html={result.html}
            page={pagePixelSize(result.design.page)}
          />
        ) : (
          <div style={{ aspectRatio: `${String(pageSize.width)} / ${String(pageSize.height)}` }} />
        )}
        {updating ? (
          <span
            role="status"
            className="absolute right-3 top-3 inline-flex items-center gap-2 rounded-full bg-[var(--admin-surface)] px-3 py-1.5 text-xs font-medium text-[var(--admin-on-surface)] shadow"
          >
            <Loader2 className="h-3.5 w-3.5 motion-safe:animate-spin" aria-hidden />
            Updating
          </span>
        ) : null}
      </div>

      <div aria-live="polite" className="space-y-1.5 text-sm text-[var(--admin-on-surface)]">
        {problems.map((problem) => (
          <p key={problem} className="flex items-start gap-2">
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0 text-[var(--admin-warning)]"
              aria-hidden
            />
            {problem}
          </p>
        ))}
        {result && problems.length === 0 ? (
          <p className="flex items-start gap-2">
            <Check className="mt-0.5 h-4 w-4 shrink-0 text-[var(--admin-success)]" aria-hidden />
            The name, QR code and fonts all check out.
          </p>
        ) : null}
        {trimmed ? (
          <p className="text-[var(--admin-on-surface-variant)]">
            This artwork is a different shape from the page, so its edges are trimmed.
          </p>
        ) : null}
        {result ? (
          <p className="text-[var(--admin-on-surface-variant)]">
            Page size: {formatPageSize(result.design.page)}
          </p>
        ) : null}
      </div>
    </div>
  );
}
