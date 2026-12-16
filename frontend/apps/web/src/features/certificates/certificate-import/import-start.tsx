"use client";

import { useState } from "react";
import { Download, FileUp, Loader2 } from "lucide-react";
import { CERTIFICATE_FIELDS } from "./certificate-fields";

const STARTER_KIT = "/certificates/certificate-starter-kit.pptx";

const EXPORT_STEPS = [
  {
    tool: "Canva",
    steps: "Share, Download, PDF Print. Leave “Flatten PDF” and “Crop marks” off.",
  },
  { tool: "PowerPoint", steps: "File, Export, PDF." },
  { tool: "Illustrator and Figma", steps: "export a PDF without outlining the text." },
];

/** The first step: choose a file, with what to type in the design beforehand. */
export function ImportStart({
  reading,
  disabled,
  showGuide,
  onChoose,
  onDropFile,
}: {
  reading: boolean;
  disabled: boolean;
  showGuide: boolean;
  onChoose: () => void;
  onDropFile: (file: File) => void;
}) {
  const [dragging, setDragging] = useState(false);
  return (
    <div className="overflow-y-auto p-5">
      <button
        type="button"
        disabled={disabled}
        onClick={onChoose}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => {
          setDragging(false);
        }}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          const dropped = event.dataTransfer.files[0];
          if (dropped) onDropFile(dropped);
        }}
        className={`flex w-full flex-col items-center gap-2 rounded-xl border-2 border-dashed px-6 py-10 text-center transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--admin-primary)] disabled:cursor-wait ${
          dragging
            ? "border-[var(--admin-primary)] bg-[var(--admin-primary-container)]/40"
            : "border-[var(--admin-outline)] bg-[var(--admin-surface-low)] hover:border-[var(--admin-primary)]"
        }`}
      >
        {reading ? (
          <Loader2
            className="h-7 w-7 text-[var(--admin-primary)] motion-safe:animate-spin"
            aria-hidden
          />
        ) : (
          <FileUp className="h-7 w-7 text-[var(--admin-primary)]" aria-hidden />
        )}
        <span role="status" className="text-base font-semibold text-[var(--admin-on-surface)]">
          {reading ? "Reading your design…" : "Choose a file, or drop it here"}
        </span>
        <span className="text-sm text-[var(--admin-on-surface-variant)]">
          PDF works best. PNG, JPG and WebP can be used as artwork.
        </span>
      </button>

      {showGuide ? (
        <div className="mt-6 grid gap-6 sm:grid-cols-2">
          <section>
            <h3 className="text-sm font-semibold text-[var(--admin-on-surface)]">
              Type these where details go
            </h3>
            <dl className="mt-3 space-y-2">
              {[
                ...CERTIFICATE_FIELDS.filter((field) => field.key !== "verification_url"),
                { tag: "{{qr}}", label: "QR code" },
              ].map((field) => (
                <div key={field.tag} className="flex items-baseline gap-3 text-sm">
                  <dt className="w-36 shrink-0">
                    <code className="rounded bg-[var(--admin-surface-high)] px-1.5 py-0.5 text-xs text-[var(--admin-on-surface)]">
                      {field.tag}
                    </code>
                  </dt>
                  <dd className="text-[var(--admin-on-surface-variant)]">{field.label}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-3 text-sm text-[var(--admin-on-surface-variant)]">
              Each one keeps its font, size and colour. Put {"{{qr}}"} inside a square to set the
              code&apos;s size.
            </p>
          </section>
          <section>
            <h3 className="text-sm font-semibold text-[var(--admin-on-surface)]">
              Then save it as a PDF
            </h3>
            <ul className="mt-3 space-y-2 text-sm text-[var(--admin-on-surface-variant)]">
              {EXPORT_STEPS.map(({ tool, steps }) => (
                <li key={tool}>
                  <b className="font-semibold text-[var(--admin-on-surface)]">{tool}:</b> {steps}
                </li>
              ))}
            </ul>
            <a
              href={STARTER_KIT}
              download
              className="mt-4 inline-flex items-center gap-2 rounded-md text-sm font-semibold text-[var(--admin-primary)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--admin-primary)]"
            >
              <Download className="h-4 w-4" aria-hidden />
              Download a ready-made file to start from
            </a>
            <p className="mt-1 text-sm text-[var(--admin-on-surface-variant)]">
              A PowerPoint file. You can open it in Canva too.
            </p>
          </section>
        </div>
      ) : null}
    </div>
  );
}
