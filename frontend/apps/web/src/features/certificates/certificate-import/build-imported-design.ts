/**
 * Turns what was read from a file into a certificate design: the artwork as a
 * background, and live fields exactly where the file had them.
 */
import type {
  CertificateDesignDocument,
  CertificateDesignElement,
  CertificateDesignFont,
  CertificateTextElement,
} from "@atlas/contracts/certificates/certificate-design-document";
import { primaryFontFamily } from "@atlas/contracts/certificates/certificate-fonts.catalog";
import { PX_PER_MM } from "../certificate-builder/studio-units";
import {
  CERTIFICATE_FIELDS,
  type CertificateFieldKey,
  type LineReading,
} from "./certificate-fields";
import type { PdfBox, PdfTextLine } from "./pdf-page-text";

export type ImportedLine = PdfTextLine & {
  reading: LineReading;
  /** The PDF form field this came from, instead of drawn text. */
  formField?: boolean;
  align?: "left" | "center" | "right";
};

/** What a line becomes: part of the picture, live details, fixed editable text, or the QR code. */
export type LineRole = "picture" | "field" | "text" | "qr" | CertificateFieldKey;

export type FontChoice = { value: string; weight: number; italic: boolean };

export type TextMeasure = (args: {
  text: string;
  fontFamily: string;
  fontWeight: number;
  italic: boolean;
  fontSize: number;
}) => { width: number; ascent: number; descent: number };

/** Room above and below the letters, so that a script font's long strokes aren't cut off. */
const LINE_HEIGHT = 1.6;
const DEFAULT_QR_MM = 28;

export function defaultRole(line: ImportedLine): LineRole {
  if (line.reading.kind === "field") return "field";
  if (line.reading.kind === "qr") return "qr";
  return "picture";
}

/**
 * The lines that leave the picture: the live ones, copies of them drawn for a
 * shadow or outline, and any that can only be left out together with them.
 */
export function linesLeavingPicture(
  lines: readonly ImportedLine[],
  roles: Readonly<Record<string, LineRole>>,
): { live: ImportedLine[]; copies: ImportedLine[]; pulled: ImportedLine[] } {
  const roleOf = (line: ImportedLine) => roles[line.id] ?? defaultRole(line);
  const live: ImportedLine[] = [];
  const copies: ImportedLine[] = [];
  for (const line of lines) {
    if (roleOf(line) === "picture") continue;
    const original = live.find((other) => isCopy(other, line));
    if (original) copies.push(line);
    else live.push(line);
  }
  for (const line of lines) {
    if (roleOf(line) === "picture" && live.some((other) => isCopy(other, line))) copies.push(line);
  }
  const gone = new Set([...live, ...copies].map((line) => line.id));
  const pulled: ImportedLine[] = [];
  const queue = [...live, ...copies];
  for (let next = queue.shift(); next; next = queue.shift()) {
    for (const id of next.linked) {
      const line = lines.find((candidate) => candidate.id === id);
      if (!line || gone.has(id)) continue;
      gone.add(id);
      pulled.push(line);
      queue.push(line);
    }
  }
  return { live, copies, pulled };
}

function isCopy(a: ImportedLine, b: ImportedLine): boolean {
  return (
    a.id !== b.id &&
    a.text === b.text &&
    Math.abs(a.x - b.x) < a.size * 0.4 &&
    Math.abs(a.y - b.y) < a.size * 0.4
  );
}

type Page = { width: number; height: number };

function inferAlign(
  line: ImportedLine,
  others: readonly ImportedLine[],
  boxes: readonly PdfBox[],
  page: Page,
): "left" | "center" | "right" {
  if (line.align) return line.align;
  const centre = line.x + line.width / 2;
  if (Math.abs(centre - page.width / 2) < page.width * 0.015) return "center";
  const near = Math.max(2, line.size * 0.15);
  const flat = others.filter((other) => other.angle === line.angle);
  if (flat.some((other) => Math.abs(other.x - line.x) < near)) return "left";
  if (flat.some((other) => Math.abs(other.x + other.width / 2 - centre) < near)) return "center";
  if (flat.some((other) => Math.abs(other.x + other.width - line.x - line.width) < near)) {
    return "right";
  }
  // A name over a signature rule, or in a panel, is centred on it.
  const onShape = boxes.some(
    (box) =>
      box.width < page.width * 0.6 &&
      box.width > line.width &&
      Math.abs(box.x + box.width / 2 - centre) < near &&
      box.y + box.height > line.y - line.size * 2 &&
      box.y < line.y + line.size * 2,
  );
  return onShape ? "center" : "left";
}

/** How much room a line has before the page's edge or other words on its level. */
function roomFor(
  line: ImportedLine,
  align: "left" | "center" | "right",
  others: readonly ImportedLine[],
  page: Page,
): { x: number; width: number } {
  const edge = page.width * 0.05;
  const gap = line.size * 0.5;
  let left = Math.min(edge, line.x);
  let right = Math.max(page.width - edge, line.x + line.width);
  for (const other of others) {
    const sameLevel =
      other.y - other.size * 0.8 < line.y + line.size * 0.25 &&
      other.y + other.size * 0.25 > line.y - line.size * 0.8;
    if (!sameLevel || other.angle !== 0) continue;
    if (other.x + other.width <= line.x + 1) left = Math.max(left, other.x + other.width + gap);
    else if (other.x >= line.x + line.width - 1) right = Math.min(right, other.x - gap);
  }
  left = Math.min(left, line.x);
  right = Math.max(right, line.x + line.width);
  if (align === "left") return { x: line.x, width: right - line.x };
  if (align === "right") return { x: left, width: line.x + line.width - left };
  const centre = line.x + line.width / 2;
  const half = Math.min(centre - left, right - centre);
  return { x: centre - half, width: half * 2 };
}

/** The square a QR tag sits in, or a square around the tag when there is none. */
export function qrBoxFor(line: PdfTextLine, boxes: readonly PdfBox[], page: Page): PdfBox {
  const x = line.x + line.width / 2;
  const y = line.y - line.size * 0.35;
  const smallest = 10 * PX_PER_MM;
  const squares = boxes
    .filter(
      (box) =>
        Math.abs(box.width / box.height - 1) < 0.15 &&
        box.width >= smallest &&
        box.width <= Math.min(page.width, page.height) * 0.4 &&
        x > box.x &&
        x < box.x + box.width &&
        y > box.y &&
        y < box.y + box.height,
    )
    .sort((a, b) => a.width - b.width);
  const square = squares[0];
  if (square) {
    const inset = square.width * 0.05;
    const side = Math.min(square.width, square.height) - inset * 2;
    return {
      x: square.x + (square.width - side) / 2,
      y: square.y + (square.height - side) / 2,
      width: side,
      height: side,
    };
  }
  const side = DEFAULT_QR_MM * PX_PER_MM;
  const keep = (value: number, limit: number) => Math.max(0, Math.min(value, limit - side));
  return {
    x: keep(x - side / 2, page.width),
    y: keep(y - side / 2, page.height),
    width: side,
    height: side,
  };
}

const LABELS = new Map(CERTIFICATE_FIELDS.map((field) => [field.key, field.label]));
const round = (value: number) => Math.round(value * 100) / 100;
const millimetres = (pixels: number) => round(pixels / PX_PER_MM);

/** What the designer calls it: the details it shows, or else its first words. */
function nameFor(text: string, words: string): string {
  const shown = [...text.matchAll(/\{\{(\w+)\}\}/g)].flatMap(
    ([, key]) => LABELS.get(key as CertificateFieldKey) ?? [],
  );
  if (shown.length > 0) return shown.join(", ");
  return words.length <= 40 ? words : `${words.slice(0, 40).replace(/\s+\S*$/, "")}…`;
}

function textElement(args: {
  line: ImportedLine;
  role: LineRole;
  id: string;
  zIndex: number;
  others: readonly ImportedLine[];
  boxes: readonly PdfBox[];
  page: Page;
  font: FontChoice;
  measure: TextMeasure;
}): CertificateTextElement {
  const { line, role, page, font } = args;
  const own = role !== "field" && role !== "text" && role !== "picture" && role !== "qr";
  const text = own
    ? `{{${role}}}`
    : role === "field" && line.reading.kind === "field"
      ? line.reading.template
      : line.text;
  const only = /^\{\{(\w+)\}\}$/.exec(text)?.[1];
  const align = inferAlign(line, args.others, args.boxes, page);
  const metrics = args.measure({
    text: line.text,
    fontFamily: font.value,
    fontWeight: font.weight,
    italic: font.italic,
    fontSize: line.size,
  });
  const height = line.size * LINE_HEIGHT;
  // Where this font puts its baseline inside a line of this height.
  const baseline = (height - metrics.ascent - metrics.descent) / 2 + metrics.ascent;
  const turned = line.angle !== 0;
  const radians = (line.angle * Math.PI) / 180;
  const room = turned
    ? { x: line.x, width: Math.max(line.width * 1.05, line.size * 8) }
    : line.formField
      ? { x: line.x, width: line.width }
      : roomFor(line, align, args.others, page);
  return {
    id: args.id,
    type: "text",
    name: nameFor(text, line.text),
    x: millimetres(turned ? line.x + baseline * Math.sin(radians) : room.x),
    y: millimetres(turned ? line.y - baseline * Math.cos(radians) : line.y - baseline),
    width: Math.max(1, millimetres(room.width)),
    height: Math.max(1, millimetres(height)),
    ...(turned ? { rotation: round(line.angle) } : {}),
    zIndex: args.zIndex,
    text,
    fontFamily: font.value,
    fontSize: round(line.size),
    fontWeight: font.weight,
    ...(font.italic ? { fontStyle: "italic" } : {}),
    color: line.color,
    align: turned ? "left" : align,
    lineHeight: LINE_HEIGHT,
    ...(line.letterSpacing ? { letterSpacing: round(line.letterSpacing) } : {}),
    ...(only ? { variableKey: only } : {}),
    ...(role === "text" ? { autoFit: true } : {}),
  };
}

export function buildImportedDesign(args: {
  lines: readonly ImportedLine[];
  roles: Readonly<Record<string, LineRole>>;
  boxes: readonly PdfBox[];
  /** The page in CSS pixels. */
  page: Page;
  background: string;
  fontFor: (line: ImportedLine) => FontChoice;
  measure: TextMeasure;
  uploadedFonts: readonly CertificateDesignFont[];
  /** Details the file has no place for, to be added where there is usually room. */
  add: readonly (CertificateFieldKey | "qr")[];
  /** Whether the artwork is dark at a place, so that added words can be read there. */
  isDark: (box: { x: number; y: number; width: number; height: number }) => boolean;
}): CertificateDesignDocument {
  const { lines, roles, page } = args;
  const { live, pulled } = linesLeavingPicture(lines, roles);
  const elements: CertificateDesignElement[] = [];
  const next = () => ({ id: `import-${String(elements.length + 1)}`, zIndex: elements.length + 1 });

  for (const line of [...live, ...pulled]) {
    const chosen = roles[line.id] ?? defaultRole(line);
    const role = chosen === "picture" ? "text" : chosen;
    if (role === "qr") {
      const box = qrBoxFor(line, args.boxes, page);
      elements.push({
        ...next(),
        type: "qr",
        name: "Verification QR",
        x: millimetres(box.x),
        y: millimetres(box.y),
        width: millimetres(box.width),
        height: millimetres(box.height),
        valueSource: "verification_url",
      });
      continue;
    }
    elements.push(
      textElement({
        ...next(),
        line,
        role,
        others: lines.filter((other) => other.id !== line.id && !isCopy(line, other)),
        boxes: args.boxes,
        page,
        font: args.fontFor(line),
        measure: args.measure,
      }),
    );
  }

  const w = page.width / PX_PER_MM;
  const h = page.height / PX_PER_MM;
  const places: Record<CertificateFieldKey, { y: number; size: number; weight: number }> = {
    recipient_name: { y: 0.43, size: 0.075, weight: 700 },
    course_title: { y: 0.58, size: 0.035, weight: 500 },
    issue_date: { y: 0.68, size: 0.024, weight: 400 },
    credential_id: { y: 0.93, size: 0.016, weight: 400 },
    verification_url: { y: 0.9, size: 0.016, weight: 400 },
  };
  for (const key of args.add) {
    if (key === "qr") {
      const side = Math.min(DEFAULT_QR_MM, Math.min(w, h) * 0.3);
      elements.push({
        ...next(),
        type: "qr",
        name: "Verification QR",
        x: round(w - side - w * 0.08),
        y: round(h - side - h * 0.1),
        width: round(side),
        height: round(side),
        valueSource: "verification_url",
      });
      continue;
    }
    const place = places[key];
    const size = round(Math.min(page.width, page.height) * place.size);
    // The words sit in the middle of their box.
    const dark = args.isDark({
      x: page.width * 0.3,
      y: page.height * place.y,
      width: page.width * 0.4,
      height: size * LINE_HEIGHT,
    });
    elements.push({
      ...next(),
      type: "text",
      name: LABELS.get(key) ?? "Text",
      x: round(w * 0.15),
      y: round(h * place.y),
      width: round(w * 0.7),
      height: round((size * LINE_HEIGHT) / PX_PER_MM),
      text: `{{${key}}}`,
      fontFamily: "Manrope, Arial, sans-serif",
      fontSize: size,
      fontWeight: place.weight,
      color: dark ? "#ffffff" : "#1a1f26",
      align: "center",
      lineHeight: LINE_HEIGHT,
      variableKey: key,
    });
  }

  const used = new Set(
    elements.flatMap((element) =>
      element.type === "text" ? [primaryFontFamily(element.fontFamily)] : [],
    ),
  );
  const fonts = args.uploadedFonts.filter((font) => used.has(font.family));
  return {
    schemaVersion: 1,
    page: {
      width: round(w),
      height: round(h),
      unit: "mm",
      orientation: w >= h ? "landscape" : "portrait",
      safeMm: 10,
    },
    background: { type: "image", value: args.background },
    elements,
    variables: CERTIFICATE_FIELDS.filter(
      (field) =>
        field.key !== "verification_url" ||
        elements.some((element) => element.type === "text" && element.text.includes(field.key)),
    ).map(({ key, label, sampleValue }) => ({ key, label, sampleValue })),
    rules: [],
    brandKitRef: null,
    ...(fonts.length > 0 ? { fonts } : {}),
  };
}
