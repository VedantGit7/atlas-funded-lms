"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, Loader2, X } from "lucide-react";
import type {
  CertificateDesignDocument,
  CertificateDesignFont,
} from "@atlas/contracts/certificates/certificate-design-document";
import {
  outlineButtonClassName,
  primaryButtonClassName,
} from "../../../app/admin/branding/_components/branding-admin-shared";
import {
  listUploadedFonts,
  loadCertificateFonts,
  uploadCertificateFont,
} from "../certificate-builder/certificate-fonts-client";
import { cancellationFlag } from "../../../lib/effect-cancellation";
import { renderStudioPreview } from "../certificate-builder/render/studio-preview";
import { saveTemplateDesign, slugifyTemplateKey } from "../certificate-builder/studio-template-api";
import { pagePixelSize } from "../certificate-builder/studio-units";
import {
  backgroundWillBeCropped,
  uploadCertificateImage,
} from "../certificate-builder/upload-certificate-image";
import {
  buildImportedDesign,
  defaultRole,
  linesLeavingPicture,
  type ImportedLine,
  type LineRole,
} from "./build-imported-design";
import { ImportDetails, type AddedField } from "./import-details";
import { createTextMeasure, fontForLine, fontsInLines } from "./import-fonts";
import { ImportPreview, type ImportPreviewResult, type ImportView } from "./import-preview";
import { ImportStart } from "./import-start";
import { readPictureShade } from "./picture-shade";
import { uploadedFontValue } from "./match-font";
import {
  CERTIFICATE_IMPORT_ACCEPT,
  openCertificateFile,
  type CertificateFile,
  type CertificatePage,
} from "./read-certificate-file";

const message = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong. Try again.";

const nameFromFile = (fileName: string) =>
  fileName
    .replace(/\.[^.]+$/, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80) || "Certificate";

/** The details the live lines of a file already show. */
function placedFields(
  live: readonly ImportedLine[],
  roles: Readonly<Record<string, LineRole>>,
): Set<string> {
  return new Set(
    live.flatMap((line) => {
      const role = roles[line.id] ?? defaultRole(line);
      if (role !== "field") return [role];
      return line.reading.kind === "field" ? line.reading.keys : [];
    }),
  );
}

type CertificateImportDialogProps = { onClose: () => void } & (
  | { replaceIn?: undefined; onCreated: (templateId: string) => void }
  | {
      /** The design whose artwork changes; its fields stay as they are. */
      replaceIn: CertificateDesignDocument;
      onReplaced: (backgroundSrc: string) => void;
    }
);

/**
 * "Import template": a certificate designed elsewhere becomes a design here.
 * The file is read in the browser; only the finished artwork is uploaded.
 */
export function CertificateImportDialog(props: CertificateImportDialogProps) {
  const { onClose, replaceIn } = props;
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<CertificateFile | null>(null);
  const [mounted, setMounted] = useState(false);
  const [busy, setBusy] = useState<"reading" | "saving" | "font" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [file, setFile] = useState<CertificateFile | null>(null);
  const [page, setPage] = useState<CertificatePage | null>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [name, setName] = useState("");
  const [roles, setRoles] = useState<Record<string, LineRole>>({});
  const [chosenFonts, setChosenFonts] = useState<Record<string, string>>({});
  const [uploadedFonts, setUploadedFonts] = useState<CertificateDesignFont[]>([]);
  const [added, setAdded] = useState<AddedField[]>([]);
  const [view, setView] = useState<ImportView>("sample");
  const [original, setOriginal] = useState<string | null>(null);
  const [result, setResult] = useState<ImportPreviewResult | null>(null);
  const [drawing, setDrawing] = useState(false);

  useEffect(() => {
    setMounted(true);
    const before = document.activeElement;
    void listUploadedFonts()
      .then(setUploadedFonts)
      .catch(() => {
        // Uploaded fonts are extra: without them the built-in ones still match.
      });
    return () => {
      fileRef.current?.close();
      if (before instanceof HTMLElement) before.focus();
    };
  }, []);

  useEffect(() => {
    if (mounted) dialogRef.current?.focus();
  }, [mounted]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // The designer listens for keys too (Delete, undo): not while this is open.
      event.stopPropagation();
      if (event.key === "Escape" && busy === null) onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [busy, onClose]);

  const showPage = useCallback(async (opened: CertificateFile, number: number) => {
    const next = await opened.page(number);
    const image = await next.preview([]);
    const found = placedFields(linesLeavingPicture(next.lines, {}).live, {});
    const wanted: AddedField[] =
      next.lines.length === 0
        ? ["recipient_name", "course_title", "issue_date", "qr"]
        : ["recipient_name", "qr"];
    setAdded(wanted.filter((key) => !found.has(key)));
    setRoles({});
    setChosenFonts({});
    setResult(null);
    setOriginal(image);
    setPageNumber(number);
    setPage(next);
    setView("sample");
  }, []);

  /** Runs one step at a time, with its error shown in the dialog. */
  const run = useCallback(
    async (step: "reading" | "saving" | "font", work: () => Promise<void>) => {
      setBusy(step);
      setError(null);
      try {
        await work();
      } catch (caught) {
        setError(message(caught));
      } finally {
        setBusy(null);
      }
    },
    [],
  );

  const openFile = (chosen: File) =>
    run("reading", async () => {
      const opened = await openCertificateFile(chosen);
      fileRef.current?.close();
      fileRef.current = opened;
      setFile(opened);
      setName(nameFromFile(opened.name));
      await showPage(opened, 1);
    });

  const leaving = useMemo(() => linesLeavingPicture(page?.lines ?? [], roles), [page, roles]);
  const hidden = useMemo(() => [...leaving.live, ...leaving.copies, ...leaving.pulled], [leaving]);
  const fonts = useMemo(
    () =>
      fontsInLines(
        [...leaving.live, ...leaving.pulled].filter(
          (line) => (roles[line.id] ?? defaultRole(line)) !== "qr",
        ),
        uploadedFonts,
        chosenFonts,
      ),
    [leaving, roles, uploadedFonts, chosenFonts],
  );

  /** The design these choices give, on the given artwork. */
  const buildDesign = useCallback(
    async (current: CertificatePage, background: string): Promise<CertificateDesignDocument> => {
      if (replaceIn) return { ...replaceIn, background: { type: "image", value: background } };
      await loadCertificateFonts(
        [...fonts.values()].map((font) => font.match.value),
        uploadedFonts,
      );
      const measure = createTextMeasure();
      return buildImportedDesign({
        lines: current.lines,
        roles,
        boxes: current.boxes,
        page: current.size,
        background,
        fontFor: (line) => {
          const match = fonts.get(line.font)?.match;
          return match
            ? fontForLine(line, match, measure)
            : { value: "Arial, Helvetica, sans-serif", weight: 400, italic: false };
        },
        measure,
        uploadedFonts,
        add: added,
        isDark: await readPictureShade(await current.preview([]), current.size),
      });
    },
    [added, fonts, replaceIn, roles, uploadedFonts],
  );

  useEffect(() => {
    if (!page || view === "file") return;
    const effect = cancellationFlag();
    setDrawing(true);
    void (async () => {
      try {
        const design = await buildDesign(page, await page.preview(hidden));
        const drawn = await renderStudioPreview(design, view, {
          watermark: false,
          showBleedSafe: false,
        });
        if (!effect.isCancelled()) setResult({ design, ...drawn });
      } catch (caught) {
        if (!effect.isCancelled()) setError(message(caught));
      } finally {
        if (!effect.isCancelled()) setDrawing(false);
      }
    })();
    return () => {
      effect.cancel();
    };
  }, [buildDesign, hidden, page, view]);

  const uploadFont = (fontName: string, chosen: File) =>
    run("font", async () => {
      const font = await uploadCertificateFont(chosen);
      setUploadedFonts((current) => [...current, font]);
      setChosenFonts((current) => ({ ...current, [fontName]: uploadedFontValue(font.family) }));
    });

  const finish = () =>
    run("saving", async () => {
      if (!page) return;
      const artwork = await uploadCertificateImage(await page.artwork(hidden));
      if (props.replaceIn) {
        props.onReplaced(artwork.src);
        return;
      }
      const title = name.trim() || "Certificate";
      const created = await saveTemplateDesign({
        key: slugifyTemplateKey(`${title.slice(0, 48)}-${Date.now().toString(36)}`),
        name: title,
        templateJson: await buildDesign(page, artwork.src),
      });
      props.onCreated(created.data.id);
    });

  const startAgain = () => {
    fileRef.current?.close();
    fileRef.current = null;
    setFile(null);
    setPage(null);
    setResult(null);
    setOriginal(null);
    setError(null);
  };

  if (!mounted) return null;

  const locked = busy !== null;
  const copies = new Set(leaving.copies.map((line) => line.id));
  const lines = (page?.lines ?? []).filter((line) => !copies.has(line.id));
  const isFound = (line: ImportedLine) =>
    line.reading.kind !== "fixed" || roles[line.id] !== undefined;

  return createPortal(
    <div className="admin-theme fixed inset-0 z-[80] flex items-center justify-center !bg-transparent sm:p-4">
      <button
        type="button"
        aria-label="Close"
        tabIndex={-1}
        className="absolute inset-0 bg-[var(--admin-scrim)]"
        disabled={locked}
        onClick={onClose}
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`relative z-10 flex max-h-[100dvh] w-full flex-col overflow-hidden border border-[var(--admin-border)] bg-[var(--admin-surface)] shadow-xl outline-none motion-safe:animate-in motion-safe:fade-in-0 motion-safe:zoom-in-95 motion-safe:duration-200 sm:max-h-[calc(100dvh-2rem)] sm:rounded-xl ${
          page ? "max-w-6xl" : "max-w-3xl"
        }`}
      >
        <header className="flex items-start justify-between gap-3 border-b border-[var(--admin-border)] px-5 py-4">
          <div className="min-w-0">
            <h2 id={titleId} className="text-lg font-bold text-[var(--admin-on-surface)]">
              {replaceIn ? "Replace artwork" : "Import a template"}
            </h2>
            <p className="mt-0.5 text-sm text-[var(--admin-on-surface-variant)]">
              {replaceIn
                ? "Upload the new version of your design. Every field stays where it is."
                : page
                  ? "Check what we found, then open it in the designer."
                  : "Bring in a certificate you designed in Canva, PowerPoint, Illustrator or Figma."}
            </p>
          </div>
          <button
            type="button"
            aria-label="Close"
            disabled={locked}
            onClick={onClose}
            className="rounded-lg p-2 text-[var(--admin-on-surface-variant)] transition-colors hover:bg-[var(--admin-surface-high)] hover:text-[var(--admin-on-surface)] focus-visible:outline-2 focus-visible:outline-[var(--admin-primary)] disabled:opacity-50"
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        </header>

        <input
          ref={inputRef}
          type="file"
          hidden
          accept={CERTIFICATE_IMPORT_ACCEPT}
          aria-label="Choose a certificate design"
          onChange={(event) => {
            const chosen = event.target.files?.[0];
            event.target.value = "";
            if (chosen) void openFile(chosen);
          }}
        />

        {error ? (
          <p
            role="alert"
            className="flex items-start gap-2 border-b border-[var(--admin-border)] px-5 py-3 text-sm font-medium text-[var(--admin-danger)]"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            {error}
          </p>
        ) : null}

        {page ? (
          <div className="grid min-h-0 flex-1 overflow-y-auto lg:grid-cols-[minmax(0,1fr)_22rem] lg:overflow-hidden">
            <ImportPreview
              view={view}
              onView={setView}
              original={original}
              result={result}
              pageSize={page.size}
              updating={drawing || busy === "reading"}
              trimmed={
                replaceIn
                  ? backgroundWillBeCropped(page.size, pagePixelSize(replaceIn.page))
                  : false
              }
              unknownTags={
                replaceIn
                  ? []
                  : lines.flatMap((line) =>
                      line.reading.kind === "unknown" && roles[line.id] === undefined
                        ? [line.reading.tag]
                        : [],
                    )
              }
              pageNumber={pageNumber}
              pageCount={file?.pageCount ?? 1}
              onPage={(number) => {
                if (file) void run("reading", () => showPage(file, number));
              }}
              disabled={locked}
            />
            <div className="flex min-w-0 flex-col border-t border-[var(--admin-border)] lg:min-h-0 lg:border-l lg:border-t-0">
              <div className="flex-1 space-y-6 p-5 lg:min-h-0 lg:overflow-y-auto">
                {replaceIn ? (
                  <p className="text-sm text-[var(--admin-on-surface)]">
                    {hidden.length > 0
                      ? "The {{tags}} in this file are left out, because your design already has those fields."
                      : "If a field no longer lines up, move it in the designer afterwards."}
                  </p>
                ) : (
                  <>
                    {page.notes.map((note) => (
                      <p
                        key={note}
                        className="rounded-lg bg-[var(--admin-surface-high)] px-3 py-2.5 text-sm text-[var(--admin-on-surface)]"
                      >
                        {note}
                      </p>
                    ))}
                    <ImportDetails
                      name={name}
                      onName={setName}
                      found={lines.filter(isFound)}
                      others={lines.filter((line) => !isFound(line))}
                      roles={roles}
                      onRole={(lineId, role) => {
                        setRoles((current) => ({ ...current, [lineId]: role }));
                      }}
                      placed={placedFields(leaving.live, roles)}
                      added={added}
                      onAdded={setAdded}
                      fonts={[...fonts.values()]}
                      uploadedFonts={uploadedFonts}
                      onFont={(fontName, value) => {
                        setChosenFonts((current) => ({ ...current, [fontName]: value }));
                      }}
                      onUploadFont={(fontName, chosen) => void uploadFont(fontName, chosen)}
                      disabled={locked}
                    />
                  </>
                )}
              </div>
              <footer className="sticky bottom-0 flex items-center justify-between gap-3 border-t border-[var(--admin-border)] bg-[var(--admin-surface)] px-5 py-4">
                <button
                  type="button"
                  disabled={locked}
                  onClick={startAgain}
                  className={outlineButtonClassName}
                >
                  Choose another
                </button>
                <button
                  type="button"
                  disabled={locked || drawing}
                  onClick={() => void finish()}
                  className={primaryButtonClassName}
                >
                  {busy === "saving" ? (
                    <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden />
                  ) : null}
                  {busy === "saving"
                    ? "Saving…"
                    : replaceIn
                      ? "Replace artwork"
                      : "Open in designer"}
                </button>
              </footer>
            </div>
          </div>
        ) : (
          <ImportStart
            reading={busy === "reading"}
            disabled={locked}
            showGuide={!replaceIn}
            onChoose={() => inputRef.current?.click()}
            onDropFile={(dropped) => void openFile(dropped)}
          />
        )}
      </div>
    </div>,
    document.body,
  );
}
