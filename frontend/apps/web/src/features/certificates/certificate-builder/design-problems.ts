import type {
  CertificateDesignDocument,
  CertificateDesignElement,
} from "@atlas/contracts/certificates/certificate-design-document";
import {
  CERTIFICATE_FONTS,
  primaryFontFamily,
} from "@atlas/contracts/certificates/certificate-fonts.catalog";
import { fromPx, pagePixelSize, toPx } from "./studio-units";

/** A printed QR code smaller than this is hard for a phone to read. */
const MIN_QR_MM = 20;

const AVAILABLE_FONTS = new Set(CERTIFICATE_FONTS.map((font) => primaryFontFamily(font.value)));

type Box = { left: number; top: number; right: number; bottom: number };

/** The space an element takes on the page, with its turn (about its top left corner). */
function boxOf(element: CertificateDesignElement, doc: CertificateDesignDocument): Box {
  const unit = doc.page.unit;
  const x = toPx(element.x, unit);
  const y = toPx(element.y, unit);
  const width = toPx(element.width, unit);
  const height = toPx(element.height, unit);
  const radians = ((element.rotation ?? 0) * Math.PI) / 180;
  const corners = [
    [0, 0],
    [width, 0],
    [0, height],
    [width, height],
  ].map(([dx = 0, dy = 0]) => ({
    x: x + dx * Math.cos(radians) - dy * Math.sin(radians),
    y: y + dx * Math.sin(radians) + dy * Math.cos(radians),
  }));
  return {
    left: Math.min(...corners.map((corner) => corner.x)),
    top: Math.min(...corners.map((corner) => corner.y)),
    right: Math.max(...corners.map((corner) => corner.x)),
    bottom: Math.max(...corners.map((corner) => corner.y)),
  };
}

const overlaps = (a: Box, b: Box) =>
  Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
  Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;

function usesVariable(doc: CertificateDesignDocument, key: string): boolean {
  return doc.elements.some(
    (element) =>
      element.type === "text" &&
      !element.hidden &&
      (element.variableKey === key || element.text.includes(`{{${key}}}`)),
  );
}

/** What would go wrong on real certificates, in words, most important first. */
export function certificateDesignProblems(doc: CertificateDesignDocument): string[] {
  const problems: string[] = [];
  const page = pagePixelSize(doc.page);
  const offPage = (box: Box) =>
    box.left < -1 || box.top < -1 || box.right > page.width + 1 || box.bottom > page.height + 1;

  if (!usesVariable(doc, "recipient_name")) {
    problems.push("The learner's name isn't on this certificate.");
  }

  const codes = doc.elements.filter((element) => element.type === "qr" && !element.hidden);
  if (codes.length === 0) {
    problems.push("There's no QR code, so nobody can scan this certificate to check it.");
  }
  for (const code of codes) {
    const width = toPx(code.width, doc.page.unit);
    const height = toPx(code.height, doc.page.unit);
    const side = fromPx(Math.min(width, height), "mm");
    if (side < MIN_QR_MM - 0.5) {
      problems.push(
        `The QR code is ${String(Math.round(side))} mm wide. Make it at least ${String(MIN_QR_MM)} mm so phones can scan it.`,
      );
    }
    const box = boxOf(code, doc);
    if (offPage(box)) problems.push("Part of the QR code is off the page.");
    const covering = doc.elements.some(
      (other) =>
        other.id !== code.id &&
        !other.hidden &&
        other.zIndex > code.zIndex &&
        (other.type === "image" ||
          (other.type === "shape" && Boolean(other.fill) && other.fill !== "transparent")) &&
        overlaps(box, boxOf(other, doc)),
    );
    if (covering) problems.push("Something covers the QR code. Bring the code to the front.");
  }

  for (const element of doc.elements) {
    if (element.type !== "text" || element.hidden || !offPage(boxOf(element, doc))) continue;
    if (element.variableKey || element.text.includes("{{")) {
      problems.push(`“${element.name ?? "Text"}” goes off the edge of the page.`);
    }
  }

  const uploaded = new Set((doc.fonts ?? []).map((font) => font.family));
  const missing = new Set(
    doc.elements.flatMap((element) => {
      if (element.type !== "text") return [];
      const family = primaryFontFamily(element.fontFamily);
      return AVAILABLE_FONTS.has(family) || uploaded.has(family) ? [] : [family];
    }),
  );
  for (const family of missing) {
    problems.push(`The font ${family} isn't available. Upload it, or choose another one.`);
  }
  return [...new Set(problems)];
}
