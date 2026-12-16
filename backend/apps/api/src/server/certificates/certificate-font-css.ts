import type { CertificateDesignDocument } from "./certificate-design-document";
import {
  CERTIFICATE_FONT_UNICODE_RANGES,
  certificateFacesFor,
  certificateFontFaceRule,
  primaryFontFamily,
} from "./certificate-fonts.catalog";

/**
 * The fonts a design uses, written into its page: the PDF browser has no
 * network and none of these fonts. Uploaded fonts arrive already embedded
 * (withCertificateArtwork); an address that still points at the academy is left
 * out, because the browser could not sign in to read it.
 */
export async function certificateFontCss(doc: CertificateDesignDocument): Promise<string> {
  const families = doc.elements.flatMap((element) =>
    element.type === "text" ? [element.fontFamily] : [],
  );
  const used = new Set(families.map((family) => primaryFontFamily(family)));
  const uploaded = (doc.fonts ?? []).filter((font) => used.has(font.family));
  const replaced = new Set(uploaded.map((font) => font.family));
  const builtIn = certificateFacesFor(families).filter((face) => !replaced.has(face.family));

  const rules = uploaded.map((font) => certificateFontFaceRule({ ...font, data: font.src }));
  if (builtIn.length > 0) {
    const { default: files } = await import("./certificate-font-files.json");
    const byFile: Record<string, string> = files;
    for (const face of builtIn) {
      rules.push(
        certificateFontFaceRule({
          ...face,
          data: `data:font/woff2;base64,${byFile[face.file] ?? ""}`,
          unicodeRange: CERTIFICATE_FONT_UNICODE_RANGES[face.subset],
        }),
      );
    }
  }
  return rules.filter(Boolean).join("\n");
}
