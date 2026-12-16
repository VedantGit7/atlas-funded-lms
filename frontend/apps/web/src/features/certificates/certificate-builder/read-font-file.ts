import { CERTIFICATE_FONT_FAMILY } from "@atlas/contracts/certificates/certificate-fonts.catalog";
import { parseFontName } from "../certificate-import/match-font";

export type FontFileDetails = {
  family: string;
  /** One weight, or a variable font's range ("100 900"). */
  weight: string;
  style: "normal" | "italic";
  contentType: "font/ttf" | "font/otf" | "font/woff2";
  extension: "ttf" | "otf" | "woff2";
};

const NAME_FAMILY = 1;
const NAME_TYPOGRAPHIC_FAMILY = 16;
/** The font's maker does not allow it inside documents. */
const RESTRICTED_LICENCE = 0x0002;

function readTables(view: DataView): Map<string, { offset: number; length: number }> {
  const tables = new Map<string, { offset: number; length: number }>();
  const count = view.getUint16(4);
  for (let index = 0; index < count; index += 1) {
    const at = 12 + index * 16;
    const tag = String.fromCharCode(...[0, 1, 2, 3].map((byte) => view.getUint8(at + byte)));
    tables.set(tag, { offset: view.getUint32(at + 8), length: view.getUint32(at + 12) });
  }
  return tables;
}

function readFamily(view: DataView, start: number): string | null {
  const count = view.getUint16(start + 2);
  const strings = start + view.getUint16(start + 4);
  let best: { rank: number; text: string } | null = null;
  for (let index = 0; index < count; index += 1) {
    const at = start + 6 + index * 12;
    const platform = view.getUint16(at);
    const nameId = view.getUint16(at + 6);
    if (nameId !== NAME_FAMILY && nameId !== NAME_TYPOGRAPHIC_FAMILY) continue;
    const length = view.getUint16(at + 8);
    const from = strings + view.getUint16(at + 10);
    const wide = platform !== 1;
    let text = "";
    for (let byte = 0; byte + (wide ? 1 : 0) < length; byte += wide ? 2 : 1) {
      text += String.fromCharCode(wide ? view.getUint16(from + byte) : view.getUint8(from + byte));
    }
    const english = !wide || view.getUint16(at + 4) === 0x0409;
    const rank = (nameId === NAME_TYPOGRAPHIC_FAMILY ? 4 : 0) + (english ? 2 : 0) + (wide ? 1 : 0);
    if (text.trim() && rank > (best?.rank ?? -1)) best = { rank, text: text.trim() };
  }
  return best?.text ?? null;
}

function readWeightRange(view: DataView, start: number): string | null {
  const axes = start + view.getUint16(start + 4);
  const count = view.getUint16(start + 8);
  const size = view.getUint16(start + 10);
  for (let index = 0; index < count; index += 1) {
    const at = axes + index * size;
    if (view.getUint32(at) !== 0x77676874) continue; // "wght"
    const low = Math.round(view.getInt32(at + 4) / 65536);
    const high = Math.round(view.getInt32(at + 12) / 65536);
    return `${String(Math.max(1, low))} ${String(Math.min(1000, high))}`;
  }
  return null;
}

function safeFamily(name: string): string {
  const cleaned = name
    .replace(/[^\p{L}\p{N} _.&+-]/gu, " ")
    .replace(/\s+/g, " ")
    .replace(/^[^\p{L}\p{N}]+/u, "")
    .trim()
    .slice(0, 80);
  return CERTIFICATE_FONT_FAMILY.test(cleaned) ? cleaned : "Uploaded font";
}

/**
 * A font's own name, weight and style, read from inside the file. A WOFF2 file
 * is compressed, so its file name is used instead.
 */
export function readFontFile(bytes: ArrayBuffer, fileName: string): FontFileDetails {
  const view = new DataView(bytes);
  const signature = bytes.byteLength > 12 ? view.getUint32(0) : 0;
  const baseName = fileName.replace(/\.[^.]+$/, "");
  const named = parseFontName(baseName);

  if (signature === 0x774f4632) {
    const variable = /\[[^\]]*wght|variable/i.test(baseName);
    return {
      family: safeFamily(named.family),
      weight: variable ? "100 900" : String(named.weight),
      style: named.italic ? "italic" : "normal",
      contentType: "font/woff2",
      extension: "woff2",
    };
  }
  const openType = signature === 0x4f54544f;
  if (!openType && signature !== 0x00010000 && signature !== 0x74727565) {
    throw new Error("Use a TTF, OTF or WOFF2 font file.");
  }
  try {
    const tables = readTables(view);
    const os2 = tables.get("OS/2");
    const name = tables.get("name");
    const axes = tables.get("fvar");
    if (os2 && (view.getUint16(os2.offset + 8) & 0x000f) === RESTRICTED_LICENCE) {
      throw new FontLicenceError();
    }
    const weight = os2 ? view.getUint16(os2.offset + 4) : named.weight;
    const italic = os2 ? (view.getUint16(os2.offset + 62) & 1) === 1 : named.italic;
    return {
      family: safeFamily((name && readFamily(view, name.offset)) ?? named.family),
      weight: (axes && readWeightRange(view, axes.offset)) ?? String(weight || 400),
      style: italic ? "italic" : "normal",
      contentType: openType ? "font/otf" : "font/ttf",
      extension: openType ? "otf" : "ttf",
    };
  } catch (error) {
    if (error instanceof FontLicenceError) throw error;
    throw new Error("This font file can't be read. Choose another file.", { cause: error });
  }
}

export class FontLicenceError extends Error {
  constructor() {
    super("This font's licence doesn't allow it inside documents. Choose another font.");
  }
}
