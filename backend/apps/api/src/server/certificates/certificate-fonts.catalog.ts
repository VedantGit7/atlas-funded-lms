/**
 * The fonts a certificate can use. One list for the designer, its preview and
 * the PDF maker, so a certificate looks the same in all three.
 *
 * The PDF browser has only the fonts its system packages bring, which is none
 * of these, so every face here is written into the page it renders. Georgia
 * cannot be shipped: Gelasio, drawn to the same widths, stands in for it under
 * Georgia's name. Arial and Times New Roman are not listed because the PDF
 * browser already has their same-width stand-ins (Liberation).
 *
 * The files are the website's own (`public/fonts`). The PDF maker's copy is
 * `certificate-font-files.json`: run `node scripts/sync-certificate-fonts.mjs`
 * after changing this list.
 */
export type CertificateFontSubset = "latin" | "latin-ext";

export type CertificateFontFace = {
  family: string;
  /** A weight, or the range a variable font covers. */
  weight: string;
  style: "normal" | "italic";
  subset: CertificateFontSubset;
  /** Path under the website's `/fonts/`. */
  file: string;
};

export const CERTIFICATE_FONT_UNICODE_RANGES: Record<CertificateFontSubset, string> = {
  latin:
    "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD",
  "latin-ext":
    "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF",
};

export const CERTIFICATE_FONT_FACES: readonly CertificateFontFace[] = [
  {
    family: "Manrope",
    weight: "200 800",
    style: "normal",
    subset: "latin",
    file: "manrope/v1/normal-latin.e310b55a7fd9.woff2",
  },
  {
    family: "Manrope",
    weight: "200 800",
    style: "normal",
    subset: "latin-ext",
    file: "manrope/v1/normal-latin-ext.ce093b341d9c.woff2",
  },
  {
    family: "Plus Jakarta Sans",
    weight: "200 800",
    style: "normal",
    subset: "latin",
    file: "plus-jakarta-sans/v12/normal-latin.cd8db90cd950.woff2",
  },
  {
    family: "Plus Jakarta Sans",
    weight: "200 800",
    style: "normal",
    subset: "latin-ext",
    file: "plus-jakarta-sans/v12/normal-latin-ext.0303e02b53b0.woff2",
  },
  {
    family: "Inter",
    weight: "100 900",
    style: "normal",
    subset: "latin",
    file: "inter/v20/normal-latin.c940764593d0.woff2",
  },
  {
    family: "Inter",
    weight: "100 900",
    style: "normal",
    subset: "latin-ext",
    file: "inter/v20/normal-latin-ext.a28eb6d3ccb5.woff2",
  },
  {
    family: "Cormorant Garamond",
    weight: "300 700",
    style: "normal",
    subset: "latin",
    file: "cormorant-garamond/v21/normal-latin.5d618c462b7a.woff2",
  },
  {
    family: "Cormorant Garamond",
    weight: "300 700",
    style: "normal",
    subset: "latin-ext",
    file: "cormorant-garamond/v21/normal-latin-ext.9dc38267bdee.woff2",
  },
  {
    family: "Cormorant Garamond",
    weight: "300 700",
    style: "italic",
    subset: "latin",
    file: "cormorant-garamond/v21/italic-latin.e6d6d1d73858.woff2",
  },
  {
    family: "Cormorant Garamond",
    weight: "300 700",
    style: "italic",
    subset: "latin-ext",
    file: "cormorant-garamond/v21/italic-latin-ext.06bc9a8c179a.woff2",
  },
  {
    family: "Playfair Display",
    weight: "700",
    style: "normal",
    subset: "latin",
    file: "playfair-display/v40/normal-latin.02af2688dd8c.woff2",
  },
  {
    family: "Playfair Display",
    weight: "700",
    style: "normal",
    subset: "latin-ext",
    file: "playfair-display/v40/normal-latin-ext.29e6381bb7b5.woff2",
  },
  {
    family: "Georgia",
    weight: "400 700",
    style: "normal",
    subset: "latin",
    file: "gelasio/v1/normal-latin.ba5b902e472c.woff2",
  },
  {
    family: "Georgia",
    weight: "400 700",
    style: "normal",
    subset: "latin-ext",
    file: "gelasio/v1/normal-latin-ext.2f3f0cd29232.woff2",
  },
  {
    family: "Georgia",
    weight: "400 700",
    style: "italic",
    subset: "latin",
    file: "gelasio/v1/italic-latin.ed0963db68ab.woff2",
  },
  {
    family: "Georgia",
    weight: "400 700",
    style: "italic",
    subset: "latin-ext",
    file: "gelasio/v1/italic-latin-ext.1d3ce84fd0b5.woff2",
  },
];

/** What the designer's font menu offers: the name shown, and the CSS a design stores. */
export const CERTIFICATE_FONTS: ReadonlyArray<{ label: string; value: string }> = [
  { label: "Plus Jakarta Sans", value: '"Plus Jakarta Sans", system-ui, sans-serif' },
  { label: "Manrope", value: "Manrope, Arial, sans-serif" },
  { label: "Inter", value: "Inter, Arial, sans-serif" },
  { label: "Cormorant Garamond", value: '"Cormorant Garamond", "Times New Roman", serif' },
  { label: "Playfair Display", value: '"Playfair Display", Georgia, serif' },
  { label: "Georgia", value: "Georgia, serif" },
  { label: "Times New Roman", value: '"Times New Roman", Times, serif' },
  { label: "Arial", value: "Arial, Helvetica, sans-serif" },
];

/** The first family of a CSS font list: the font the design asks for. */
export function primaryFontFamily(fontFamily: string): string {
  return (fontFamily.split(",")[0] ?? "").trim().replace(/^["']|["']$/g, "");
}

/** The built-in faces the given text uses, by the font it asks for. */
export function certificateFacesFor(fontFamilies: Iterable<string>): CertificateFontFace[] {
  const wanted = new Set([...fontFamilies].map((family) => primaryFontFamily(family)));
  return CERTIFICATE_FONT_FACES.filter((face) => wanted.has(face.family));
}

const DATA_FONT = /^data:font\/[a-z0-9]+;base64,[A-Za-z0-9+/=]+$/;

/**
 * An `@font-face` rule, with the font itself written in. Anything that is not
 * plain font data, or a name that could end the rule, gives no rule at all.
 */
export function certificateFontFaceRule(face: {
  family: string;
  weight: string;
  style: string;
  data: string;
  unicodeRange?: string;
}): string {
  if (!DATA_FONT.test(face.data) || !CERTIFICATE_FONT_FAMILY.test(face.family)) return "";
  if (!CERTIFICATE_FONT_WEIGHT.test(face.weight)) return "";
  const range = face.unicodeRange ? `unicode-range:${face.unicodeRange};` : "";
  return `@font-face{font-family:"${face.family}";font-style:${face.style === "italic" ? "italic" : "normal"};font-weight:${face.weight};src:url(${face.data});${range}}`;
}

/** A font name that is safe inside quotes in CSS. */
export const CERTIFICATE_FONT_FAMILY = /^[\p{L}\p{N}][\p{L}\p{N} _.&+-]{0,79}$/u;
/** One weight, or a variable font's range. */
export const CERTIFICATE_FONT_WEIGHT = /^\d{1,4}( \d{1,4})?$/;
