import type { CertificateDesignFont } from "@atlas/contracts/certificates/certificate-design-document";
import type { FontChoice, ImportedLine, TextMeasure } from "./build-imported-design";
import { matchFont, parseFontName, type FontMatch } from "./match-font";

const WEIGHTS = [200, 300, 400, 500, 600, 700, 800, 900];

/** Measures text with the page's loaded fonts, as the browser will draw it. */
export function createTextMeasure(): TextMeasure {
  const context = document.createElement("canvas").getContext("2d");
  return ({ text, fontFamily, fontWeight, italic, fontSize }) => {
    if (!context) return { width: 0, ascent: fontSize * 0.9, descent: fontSize * 0.25 };
    context.font = `${italic ? "italic " : ""}${String(fontWeight)} ${String(fontSize)}px ${fontFamily}`;
    const size = context.measureText(text);
    return {
      width: size.width,
      ascent: size.fontBoundingBoxAscent,
      descent: size.fontBoundingBoxDescent,
    };
  };
}

/**
 * The font for a line, at the weight the file really used. Some tools name a
 * variable font's lightest weight whatever was drawn, so when the named weight
 * does not give the width in the file, the weight that does is taken.
 */
export function fontForLine(
  line: ImportedLine,
  match: FontMatch,
  measure: TextMeasure,
): FontChoice {
  const named = { value: match.value, weight: match.weight, italic: match.italic };
  const drawn = line.width - line.letterSpacing * Math.max(0, line.text.length - 1);
  if (!match.exact || line.formField || drawn <= 0) return named;
  const miss = (weight: number) =>
    Math.abs(
      measure({
        text: line.text,
        fontFamily: match.value,
        fontWeight: weight,
        italic: match.italic,
        fontSize: line.size,
      }).width - drawn,
    ) / drawn;
  const namedMiss = miss(match.weight);
  if (namedMiss < 0.005) return named;
  let best = { weight: match.weight, miss: namedMiss };
  for (const weight of WEIGHTS) {
    const found = miss(weight);
    if (found < best.miss - 0.002) best = { weight, miss: found };
  }
  return { ...named, weight: best.weight };
}

const STYLE_NAMES: Record<number, string> = {
  100: "Thin",
  200: "Extra light",
  300: "Light",
  500: "Medium",
  600: "Semi bold",
  700: "Bold",
  800: "Extra bold",
  900: "Black",
};

/** "Manrope Bold", so that two weights of one font can be told apart. */
function fontLabel(name: string): string {
  if (!name) return "Unnamed font";
  const { family, weight, italic } = parseFontName(name);
  return [family, STYLE_NAMES[weight], italic ? "Italic" : ""].filter(Boolean).join(" ");
}

export type FileFont = { name: string; label: string; match: FontMatch };

/** The fonts of the lines that become live, each with what will be used for it. */
export function fontsInLines(
  lines: readonly ImportedLine[],
  uploaded: readonly CertificateDesignFont[],
  chosen: Readonly<Record<string, string>>,
): Map<string, FileFont> {
  const fonts = new Map<string, FileFont>();
  for (const line of lines) {
    if (fonts.has(line.font)) continue;
    const match = matchFont(line.font, line.serif, uploaded);
    const value = chosen[line.font];
    fonts.set(line.font, {
      name: line.font,
      label: fontLabel(line.font),
      match: value ? { ...match, value, exact: match.exact && value === match.value } : match,
    });
  }
  return fonts;
}
