import sharp from "sharp";
import type { AppIconSize } from "./app-icon";

// Kept apart from app-icon.ts, which every page loads: only the icon's own
// address needs the image library.

/** A transparent logo sits inside the circle Android may crop an icon to. */
const LOGO_SHARE = 0.56;
const MAX_LOGO_BYTES = 5 * 1024 * 1024;
const MAX_LOGO_PIXELS = 40_000_000;
const OPAQUE = 250;
const LOGO_BACKGROUND = "#ffffff";
const FALLBACK_BACKGROUND = "#224466";

/** The colour at the middle of the picture's sides, or null when they are see-through. */
async function tileColour(picture: Buffer): Promise<{ r: number; g: number; b: number } | null> {
  const size = 64;
  const { data } = await sharp(picture, { limitInputPixels: MAX_LOGO_PIXELS })
    .resize(size, size, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .ensureAlpha()
    .toColourspace("srgb")
    .raw()
    .toBuffer({ resolveWithObject: true });
  const middle = size / 2;
  const sides = [
    [middle, 1],
    [middle, size - 2],
    [1, middle],
    [size - 2, middle],
  ].map(([x = 0, y = 0]) => {
    const at = (y * size + x) * 4;
    return [data[at] ?? 0, data[at + 1] ?? 0, data[at + 2] ?? 0, data[at + 3] ?? 0] as const;
  });
  if (sides.some(([, , , alpha]) => alpha < OPAQUE)) return null;
  const average = (channel: 0 | 1 | 2) =>
    Math.round(sides.reduce((sum, side) => sum + side[channel], 0) / sides.length);
  return { r: average(0), g: average(1), b: average(2) };
}

/**
 * A home screen icon from the academy's picture. Phones round the corners
 * themselves and paint see-through parts black, so the result is always a full
 * square: a tile keeps its own colour into the corners, a bare logo gets white
 * around it.
 */
export async function renderAppIcon(picture: Buffer, size: AppIconSize): Promise<Buffer> {
  const tile = await tileColour(picture);
  const inner = tile ? size : Math.round(size * LOGO_SHARE);
  const art = await sharp(picture, { limitInputPixels: MAX_LOGO_PIXELS })
    .resize(inner, inner, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();
  return sharp({
    create: { width: size, height: size, channels: 3, background: tile ?? LOGO_BACKGROUND },
  })
    .composite([{ input: art, gravity: "centre" }])
    .removeAlpha()
    .png()
    .toBuffer();
}

/** For an academy without a usable picture: a graduation cap on its main colour. */
export async function renderDefaultAppIcon(
  size: AppIconSize,
  colour: string | undefined,
): Promise<Buffer> {
  const background = colour && /^#[0-9a-f]{6}$/i.test(colour) ? colour : FALLBACK_BACKGROUND;
  const cap = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${String(size)}" height="${String(size)}"><rect width="24" height="24" fill="${background}"/><g transform="translate(5.4 5.4) scale(.55)" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21.42 10.922a1 1 0 0 0-.019-1.838L12.83 5.18a2 2 0 0 0-1.66 0L2.6 9.08a1 1 0 0 0 0 1.832l8.57 3.908a2 2 0 0 0 1.66 0z"/><path d="M22 10v6"/><path d="M6 12.5V16a6 3 0 0 0 12 0v-3.5"/></g></svg>`;
  return sharp(Buffer.from(cap)).png().toBuffer();
}

/**
 * In local development the API stores the files itself, under the academy's
 * address, which this server can't always look up (*.localhost on Windows).
 */
function reachableSource(source: string): string {
  const url = new URL(source);
  if (url.pathname !== "/api/v1/storage/local/download") return source;
  return `${process.env["API_INTERNAL_URL"] ?? "http://127.0.0.1:3001"}${url.pathname}${url.search}`;
}

/** Null when the picture can't be read in time or is too large. */
export async function fetchAppIconSource(source: string): Promise<Buffer | null> {
  const response = await fetch(reachableSource(source), {
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok || Number(response.headers.get("content-length") ?? 0) > MAX_LOGO_BYTES) {
    await response.body?.cancel();
    return null;
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  return bytes.byteLength > 0 && bytes.byteLength <= MAX_LOGO_BYTES ? bytes : null;
}
