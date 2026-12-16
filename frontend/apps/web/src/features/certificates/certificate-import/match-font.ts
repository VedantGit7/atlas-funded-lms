import {
  CERTIFICATE_FONTS,
  primaryFontFamily,
} from "@atlas/contracts/certificates/certificate-fonts.catalog";
import type { CertificateDesignFont } from "@atlas/contracts/certificates/certificate-design-document";

/** What a font's name in a file says: "Montserrat-SemiBoldItalic" and the like. */
export type NamedFont = { family: string; weight: number; italic: boolean };

const WEIGHTS: ReadonlyArray<[RegExp, number]> = [
  [/(?:extra|ultra)[\s_-]?light/gi, 200],
  [/(?:extra|ultra)[\s_-]?bold/gi, 800],
  [/(?:semi|demi)[\s_-]?bold/gi, 600],
  [/hairline|thin/gi, 100],
  [/light/gi, 300],
  [/medium/gi, 500],
  [/black|heavy/gi, 900],
  [/bold/gi, 700],
  [/regular|normal|book/gi, 400],
];

const spaced = (name: string) =>
  name
    .replace(/[_-]+/g, " ")
    .replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, "$1 $2")
    .replace(/\s+/g, " ")
    .trim();

/** The short names PDF forms give their built-in fonts. */
const FORM_FONTS: Record<string, string> = {
  Helv: "Helvetica",
  HeBo: "Helvetica-Bold",
  HeOb: "Helvetica-Oblique",
  HeBO: "Helvetica-BoldOblique",
  TiRo: "Times-Roman",
  TiBo: "Times-Bold",
  TiIt: "Times-Italic",
  TiBI: "Times-BoldItalic",
};

/**
 * Splits a font's file or PostScript name into its family, weight and style.
 * A variable font names its starting weight before the one used
 * ("Manrope-ExtraLight-Bold"), so the last weight counts.
 */
export function parseFontName(name: string): NamedFont {
  let rest = (FORM_FONTS[name] ?? name)
    .replace(/\[[^\]]*\]/g, "")
    .replace(/(?:PS)?MT(?=$|-)|PS(?=-)|MT$/g, "");
  const italic = /italic|oblique/i.test(rest);
  rest = rest.replace(/italic|oblique/gi, " ");
  let weight = 400;
  let weightAt = -1;
  for (const [pattern, value] of WEIGHTS) {
    rest = rest.replace(pattern, (found: string, at: number) => {
      if (at > weightAt) {
        weight = value;
        weightAt = at;
      }
      return " ".repeat(found.length);
    });
  }
  const family = spaced(rest.replace(/variable(?:font)?|\bVF\b/gi, " "));
  return { family: family || "Uploaded font", weight, italic };
}

const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** Names that mean a font the designer has under another name. */
const SAME_FONT: Record<string, string> = {
  helvetica: "Arial",
  helveticaneue: "Arial",
  liberationsans: "Arial",
  arimo: "Arial",
  times: "Times New Roman",
  timesroman: "Times New Roman",
  liberationserif: "Times New Roman",
  tinos: "Times New Roman",
  gelasio: "Georgia",
};

export type FontMatch = {
  /** The CSS a design stores. */
  value: string;
  family: string;
  weight: number;
  italic: boolean;
  /** Whether this is the file's own font, not the nearest one we have. */
  exact: boolean;
};

export function uploadedFontValue(family: string): string {
  return `"${family}", Arial, sans-serif`;
}

/** The designer's font for one named in a file: the same one, or the nearest in style. */
export function matchFont(
  name: string,
  serif: boolean,
  uploaded: readonly Pick<CertificateDesignFont, "family">[] = [],
): FontMatch {
  const named = parseFontName(name);
  const wanted = plain(named.family);
  const own = uploaded.find((font) => plain(font.family) === wanted);
  if (own) {
    return { ...named, value: uploadedFontValue(own.family), family: own.family, exact: true };
  }
  const alias = SAME_FONT[wanted];
  const builtIn = CERTIFICATE_FONTS.find(
    (font) => plain(primaryFontFamily(font.value)) === plain(alias ?? wanted),
  );
  if (builtIn) return { ...named, value: builtIn.value, family: builtIn.label, exact: true };

  const nearest = serif ? "Times New Roman" : "Arial";
  const font = CERTIFICATE_FONTS.find((option) => option.label === nearest);
  return { ...named, value: font?.value ?? "Arial, sans-serif", family: nearest, exact: false };
}
