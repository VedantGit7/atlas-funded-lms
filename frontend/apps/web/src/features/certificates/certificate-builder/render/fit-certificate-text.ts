import type { CertificateDesignDocument } from "@atlas/contracts/certificates/certificate-design-document";
import { fileAsDataUrl } from "../certificate-fonts-client";

/**
 * Shrinks `data-fit` text to its box, exactly as the PDF does
 * (certificate-fit-text.ts in the API): keep the two in step. Can be run again,
 * for example once fonts have loaded. Returns the boxes whose text is still too
 * long at the smallest size.
 */
export function fitCertificateText(root: ParentNode): HTMLElement[] {
  const tooLong: HTMLElement[] = [];
  for (const box of root.querySelectorAll<HTMLElement>("[data-fit]")) {
    const view = box.ownerDocument.defaultView;
    if (!view) continue;
    box.style.fontSize = box.dataset["designedSize"] ?? box.style.fontSize;
    box.dataset["designedSize"] = box.style.fontSize;
    const style = view.getComputedStyle(box);
    const designed = Number.parseFloat(style.fontSize);
    const ratio = Number.parseFloat(style.lineHeight) / designed || 1.2;
    let size = designed;
    box.style.overflowWrap = "normal";
    const overflows = () => {
      const room = Math.max(box.clientHeight + size * 0.15, size * (ratio + 0.35));
      return box.scrollWidth > box.clientWidth + 1 || box.scrollHeight > room;
    };
    while (size > designed / 3 && overflows()) {
      size -= 0.5;
      box.style.fontSize = `${String(size)}px`;
    }
    if (overflows()) tooLong.push(box);
    box.style.overflowWrap = "break-word";
  }
  return tooLong;
}

/**
 * The preview window is locked down (no scripts), so the text is fitted in a
 * hidden copy of the page first and the result is what the preview shows.
 * `tooLong` holds the ids of the elements whose text does not fit at all.
 */
export async function fitCertificateHtml(
  html: string,
): Promise<{ html: string; tooLong: string[] }> {
  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", "allow-same-origin");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  frame.style.cssText =
    "position:fixed;left:-10000px;top:0;width:1600px;height:1200px;visibility:hidden;border:0";
  try {
    await new Promise<void>((resolve) => {
      frame.addEventListener("load", () => {
        resolve();
      });
      frame.srcdoc = html;
      document.body.appendChild(frame);
    });
    const page = frame.contentDocument;
    if (!page) return { html, tooLong: [] };
    await Promise.all(Array.from(page.fonts, (font) => font.load().catch(() => undefined)));
    const tooLong = fitCertificateText(page).map((box) => box.dataset["elementId"] ?? "");
    return { html: `<!DOCTYPE html>\n${page.documentElement.outerHTML}`, tooLong };
  } finally {
    frame.remove();
  }
}

const UPLOADED_FILE = /^\/api\/v1\/certificate-(?:images|fonts)\//;

/**
 * Uploaded pictures and fonts need a signed-in request, which the locked-down
 * preview can't make, so they are written into the design first.
 */
export async function embedUploadedFiles(
  doc: CertificateDesignDocument,
): Promise<CertificateDesignDocument> {
  const embed = async (src: string) =>
    UPLOADED_FILE.test(src)
      ? fileAsDataUrl(src, "An image in this design couldn't be loaded. Try again.")
      : src;
  return {
    ...doc,
    background:
      doc.background.type === "image"
        ? { ...doc.background, value: await embed(doc.background.value) }
        : doc.background,
    elements: await Promise.all(
      doc.elements.map(async (element) => {
        if (element.type === "image") return { ...element, src: await embed(element.src) };
        if (element.type === "signature" && element.imageSrc) {
          return { ...element, imageSrc: await embed(element.imageSrc) };
        }
        return element;
      }),
    ),
    ...(doc.fonts
      ? {
          fonts: await Promise.all(
            doc.fonts.map(async (font) => ({
              ...font,
              src: UPLOADED_FILE.test(font.src)
                ? await fileAsDataUrl(
                    font.src,
                    "A font in this design couldn't be loaded. Try again.",
                  )
                : font.src,
            })),
          ),
        }
      : {}),
  };
}
