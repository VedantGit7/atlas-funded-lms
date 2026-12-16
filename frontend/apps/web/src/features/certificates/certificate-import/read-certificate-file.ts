/**
 * Opens a certificate design made in another tool (a PDF, or a picture) and
 * gives its text, its page size, and its artwork with any lines left out.
 */
import type * as Pdfjs from "pdfjs-dist";
import { PX_PER_MM } from "../certificate-builder/studio-units";
import type { ImportedLine } from "./build-imported-design";
import { keepLabels, matchFieldName, readLineFields, type LineReading } from "./certificate-fields";
import { hiddenSteps, readPdfPageText, type PdfBox, type PdfOperatorList } from "./pdf-page-text";

export const CERTIFICATE_IMPORT_ACCEPT =
  ".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp";
const MAX_FILE_BYTES = 50 * 1024 * 1024;
/** Where the PDF reader's own helper files are (public/pdfjs). */
const PDFJS_FILES = "/pdfjs/6.5.438/";

/** Enough for a sharp print of the whole page. */
const PRINT_DPI = 300;
const MAX_PIXELS = 24_000_000;
const PREVIEW_WIDTH = 1400;
const MAX_BACKGROUND_BYTES = 9.5 * 1024 * 1024;
const COMFORTABLE_PNG_BYTES = 2.5 * 1024 * 1024;

export class CertificateFileError extends Error {}

export type CertificatePage = {
  lines: ImportedLine[];
  boxes: PdfBox[];
  /** In CSS pixels, 96 to the inch. */
  size: { width: number; height: number };
  /** Things the person should know about this file. */
  notes: string[];
  /** The artwork for the screen, without the given lines. */
  preview: (hidden: readonly ImportedLine[]) => Promise<string>;
  /** The artwork for print, without the given lines. */
  artwork: (hidden: readonly ImportedLine[]) => Promise<File>;
};

export type CertificateFile = {
  name: string;
  kind: "pdf" | "picture";
  pageCount: number;
  page: (number: number) => Promise<CertificatePage>;
  close: () => void;
};

const STANDARD_PAGES = [
  [297, 210],
  [279.4, 215.9],
] as const;

/** A page within 2 mm of A4 or Letter is that size; drawing tools round it. */
export function standardPageSize(size: { width: number; height: number }) {
  for (const [long, short] of STANDARD_PAGES) {
    const [width, height] = size.width >= size.height ? [long, short] : [short, long];
    if (
      Math.abs(size.width / PX_PER_MM - width) < 2 &&
      Math.abs(size.height / PX_PER_MM - height) < 2
    ) {
      return { width: width * PX_PER_MM, height: height * PX_PER_MM };
    }
  }
  return size;
}

function canvasBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new CertificateFileError("The artwork couldn't be saved. Try again."));
      },
      type,
      quality,
    );
  });
}

/** Flat artwork stays perfect as PNG; photos and textures are far smaller as JPG. */
async function artworkFile(canvas: HTMLCanvasElement, name: string): Promise<File> {
  const base = name.replace(/\.[^.]+$/, "") || "certificate";
  const png = await canvasBlob(canvas, "image/png");
  if (png.size <= COMFORTABLE_PNG_BYTES) {
    return new File([png], `${base}.png`, { type: "image/png" });
  }
  for (const quality of [0.95, 0.88, 0.8]) {
    const jpg = await canvasBlob(canvas, "image/jpeg", quality);
    if (jpg.size <= MAX_BACKGROUND_BYTES) {
      return new File([jpg], `${base}.jpg`, { type: "image/jpeg" });
    }
  }
  throw new CertificateFileError("This artwork is too detailed. Export a smaller version.");
}

function release(canvas: HTMLCanvasElement) {
  canvas.width = 0;
  canvas.height = 0;
}

type Widget = {
  subtype?: string;
  fieldName?: string;
  rect?: number[];
  textAlignment?: number | null;
  defaultAppearanceData?: { fontSize?: number; fontName?: string; fontColor?: ArrayLike<number> };
};

const hex = (value: number) =>
  Math.max(0, Math.min(255, Math.round(value)))
    .toString(16)
    .padStart(2, "0");

/** PDF form fields named after a detail mark its place just as typed tags do. */
function formFieldLine(
  widget: Widget,
  index: number,
  toPage: (rect: number[]) => number[],
): { line: ImportedLine; box: PdfBox } | null {
  const match = widget.fieldName ? matchFieldName(widget.fieldName) : null;
  if (widget.subtype !== "Widget" || !match || !widget.rect) return null;
  const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = toPage(widget.rect);
  const box = {
    x: Math.min(x0, x1),
    y: Math.min(y0, y1),
    width: Math.abs(x1 - x0),
    height: Math.abs(y1 - y0),
  };
  const look = widget.defaultAppearanceData;
  const size = look?.fontSize ? (look.fontSize * 96) / 72 : Math.min(box.height * 0.65, 48);
  const [red = 0, green = 0, blue = 0] = Array.from(look?.fontColor ?? []);
  const reading: LineReading =
    match.key === "qr"
      ? { kind: "qr", sure: match.exact }
      : { kind: "field", template: `{{${match.key}}}`, keys: [match.key], sure: match.exact };
  return {
    box,
    line: {
      id: `field-${String(index + 1)}`,
      text: widget.fieldName ?? "",
      x: box.x,
      y: box.y + box.height / 2 + size * 0.35,
      width: box.width,
      angle: 0,
      size,
      letterSpacing: 0,
      color: `#${hex(red)}${hex(green)}${hex(blue)}`,
      font: look?.fontName ?? "",
      serif: /^ti|times/i.test(look?.fontName ?? ""),
      ops: [],
      linked: [],
      reading,
      formField: true,
      align: widget.textAlignment === 1 ? "center" : widget.textAlignment === 2 ? "right" : "left",
    },
  };
}

async function readPdfPage(
  pdfjs: typeof Pdfjs,
  page: Pdfjs.PDFPageProxy,
  fileName: string,
): Promise<CertificatePage> {
  const natural = page.getViewport({ scale: 96 / 72 });
  const size = standardPageSize({ width: natural.width, height: natural.height });

  const draw = async (
    scale: number,
    filter?: (index: number, list: PdfOperatorList) => boolean,
  ): Promise<HTMLCanvasElement> => {
    const canvas = document.createElement("canvas");
    const viewport = page.getViewport({ scale });
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    await page.render({
      canvas,
      viewport,
      // Form fields are drawn by us, so their boxes stay out of the artwork.
      annotationMode: pdfjs.AnnotationMode.ENABLE_FORMS,
      ...(filter ? { operationsFilter: filter } : {}),
    }).promise;
    return canvas;
  };

  // The list is taken from a drawing of the page, not asked for separately:
  // the library numbers the steps differently when it only lists them.
  const previewScale = PREVIEW_WIDTH / Math.max(natural.width, natural.height) / (72 / 96);
  const seen: { steps?: PdfOperatorList } = {};
  const first = await draw(previewScale, (_index, list) => {
    seen.steps = list;
    return true;
  });
  const untouched = first.toDataURL("image/jpeg", 0.9);
  release(first);

  const getFont = (id: string) => {
    try {
      return page.commonObjs.get(id) as ReturnType<Parameters<typeof readPdfPageText>[2]>;
    } catch {
      return null;
    }
  };
  const text = seen.steps
    ? readPdfPageText(seen.steps, pdfjs.OPS, getFont, natural.transform)
    : { lines: [], boxes: [] };

  // Snapping the page to A4 can change its size by a hair: move the text along.
  const stretch = size.width / natural.width;
  const scaleBox = <T extends PdfBox>(box: T): T => ({
    ...box,
    x: box.x * stretch,
    y: box.y * stretch,
    width: box.width * stretch,
    height: box.height * stretch,
  });
  const boxes = text.boxes.map(scaleBox);
  const lines: ImportedLine[] = text.lines.map((line) => ({
    ...line,
    x: line.x * stretch,
    y: line.y * stretch,
    width: line.width * stretch,
    size: line.size * stretch,
    letterSpacing: line.letterSpacing * stretch,
    reading: readLineFields(line.text),
  }));

  const widgets = (await page.getAnnotations({ intent: "display" })) as Widget[];
  widgets.forEach((widget, index) => {
    const found = formFieldLine(widget, index, (rect) =>
      [rect.slice(0, 2), rect.slice(2, 4)].flatMap(([x = 0, y = 0]) =>
        Array.from(natural.convertToViewportPoint(x, y), (value) => Number(value) * stretch),
      ),
    );
    if (!found) return;
    lines.push(found.line);
    boxes.push(found.box);
  });

  const notes: string[] = [];
  if (lines.length === 0) {
    notes.push(
      "This file has no readable text: its words are drawn as shapes or a picture. Export it again without “flatten” or “outline text”, or add the fields below and place them yourself.",
    );
  }

  const leavingOut = (hidden: readonly ImportedLine[]) => {
    const skip = hiddenSteps(hidden);
    return (index: number) => !skip.has(index);
  };
  return {
    lines: keepLabels(lines),
    boxes,
    size,
    notes,
    preview: async (hidden) => {
      if (hidden.every((line) => line.ops.length === 0)) return untouched;
      const canvas = await draw(previewScale, leavingOut(hidden));
      const url = canvas.toDataURL("image/jpeg", 0.9);
      release(canvas);
      return url;
    },
    artwork: async (hidden) => {
      const pagePixels = natural.width * natural.height * (72 / 96) ** 2;
      const scale = Math.min(PRINT_DPI / 72, Math.sqrt(MAX_PIXELS / pagePixels));
      const canvas = await draw(scale, leavingOut(hidden));
      try {
        return await artworkFile(canvas, fileName);
      } finally {
        release(canvas);
      }
    },
  };
}

async function openPdf(file: File, bytes: ArrayBuffer): Promise<CertificateFile> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    "pdfjs-dist/build/pdf.worker.min.mjs",
    import.meta.url,
  ).toString();
  const files = new URL(PDFJS_FILES, window.location.origin).href;
  const task = pdfjs.getDocument({
    data: new Uint8Array(bytes),
    fontExtraProperties: true,
    // The same look on every computer, whatever fonts it has.
    useSystemFonts: false,
    useWorkerFetch: true,
    wasmUrl: `${files}wasm/`,
    standardFontDataUrl: `${files}standard_fonts/`,
    verbosity: 0,
  });
  let document: Pdfjs.PDFDocumentProxy;
  try {
    document = await task.promise;
  } catch (error) {
    void task.destroy();
    if (error instanceof Error && error.name === "PasswordException") {
      throw new CertificateFileError(
        "This PDF is locked with a password. Export it without one and try again.",
      );
    }
    throw new CertificateFileError("This PDF can't be opened. Export it again and try once more.");
  }
  return {
    name: file.name,
    kind: "pdf",
    pageCount: document.numPages,
    page: async (number) => readPdfPage(pdfjs, await document.getPage(number), file.name),
    close: () => {
      void task.destroy();
    },
  };
}

/** The page a picture fills: A4 or Letter when it has that shape, else as wide as A4. */
export function pageForPicture(picture: { width: number; height: number }) {
  const ratio = Math.max(picture.width, picture.height) / Math.min(picture.width, picture.height);
  const page = STANDARD_PAGES.find(([long, short]) => Math.abs(ratio / (long / short) - 1) < 0.02);
  const long = page?.[0] ?? 297;
  const short = page?.[1] ?? long / ratio;
  const [width, height] = picture.width >= picture.height ? [long, short] : [short, long];
  return { width: width * PX_PER_MM, height: height * PX_PER_MM };
}

async function openPicture(file: File): Promise<CertificateFile> {
  const url = URL.createObjectURL(file);
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
  } catch {
    URL.revokeObjectURL(url);
    throw new CertificateFileError("This picture can't be opened. Choose another file.");
  }
  const size = pageForPicture({ width: image.naturalWidth, height: image.naturalHeight });
  const dpi = Math.round((image.naturalWidth / size.width) * 96);
  const toCanvas = (scale: number) => {
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(image.naturalWidth * scale);
    canvas.height = Math.round(image.naturalHeight * scale);
    const context = canvas.getContext("2d");
    if (!context) throw new CertificateFileError("This picture can't be opened. Try again.");
    context.fillStyle = "white";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas;
  };
  const longest = Math.max(image.naturalWidth, image.naturalHeight);
  const notes = [
    "A picture has no text to read, so the fields are added for you to place. A PDF places them by itself.",
    ...(dpi < 200
      ? [
          `This picture is ${String(image.naturalWidth)} × ${String(image.naturalHeight)} px, so it prints a little soft. For A4, 3508 × 2480 px is sharp.`,
        ]
      : []),
  ];
  return {
    name: file.name,
    kind: "picture",
    pageCount: 1,
    page: () =>
      Promise.resolve({
        lines: [],
        boxes: [],
        size,
        notes,
        preview: () => {
          const canvas = toCanvas(Math.min(1, PREVIEW_WIDTH / longest));
          const data = canvas.toDataURL("image/jpeg", 0.9);
          release(canvas);
          return Promise.resolve(data);
        },
        artwork: async () => {
          if (file.size <= MAX_BACKGROUND_BYTES) return file;
          const pixels = image.naturalWidth * image.naturalHeight;
          const canvas = toCanvas(Math.min(1, Math.sqrt(MAX_PIXELS / pixels)));
          try {
            return await artworkFile(canvas, file.name);
          } finally {
            release(canvas);
          }
        },
      }),
    close: () => {
      URL.revokeObjectURL(url);
    },
  };
}

const ascii = (bytes: Uint8Array, text: string, from = 0) =>
  Array.from(text, (letter) => letter.charCodeAt(0)).every(
    (code, index) => bytes[from + index] === code,
  );

/** What a file really is, whatever its name says. */
export function certificateFileKind(
  head: Uint8Array,
  fileName: string,
): "pdf" | "picture" | { problem: string } {
  const text = Array.from(head.slice(0, 1024), (byte) => String.fromCharCode(byte)).join("");
  // Some tools write a few bytes before the PDF's own start.
  if (text.includes("%PDF-")) return "pdf";
  if (ascii(head, "\x89PNG") || ascii(head, "\xff\xd8\xff")) return "picture";
  if (ascii(head, "RIFF") && ascii(head, "WEBP", 8)) return "picture";
  const extension = /\.([a-z0-9]+)$/i.exec(fileName)?.[1]?.toLowerCase() ?? "";
  if (["ppt", "pptx", "doc", "docx", "odp", "odt", "key", "pages"].includes(extension)) {
    return {
      problem: "Save this file as a PDF first (File, then Save as or Export), then upload it.",
    };
  }
  if (["ai", "psd", "cdr", "fig", "indd", "eps", "svg", "xd", "afdesign"].includes(extension)) {
    return { problem: "Export this design as a PDF first, then upload the PDF." };
  }
  return { problem: "Use a PDF, PNG, JPG or WebP file." };
}

export async function openCertificateFile(file: File): Promise<CertificateFile> {
  if (file.size === 0) throw new CertificateFileError("This file is empty. Choose another one.");
  if (file.size > MAX_FILE_BYTES) {
    throw new CertificateFileError("Use a file smaller than 50 MB.");
  }
  const bytes = await file.arrayBuffer();
  const kind = certificateFileKind(new Uint8Array(bytes.slice(0, 1024)), file.name);
  if (typeof kind === "object") throw new CertificateFileError(kind.problem);
  return kind === "pdf" ? openPdf(file, bytes) : openPicture(file);
}
