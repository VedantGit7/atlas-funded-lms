import type { CertificateDesignDocument } from "@atlas/contracts/certificates/certificate-design-document";

/**
 * Shrinks `data-fit` text to its box, exactly as the PDF does
 * (certificate-fit-text.ts in the API): keep the two in step.
 */
export function fitCertificateText(root: ParentNode): void {
  for (const box of root.querySelectorAll<HTMLElement>("[data-fit]")) {
    const view = box.ownerDocument.defaultView;
    if (!view) continue;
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
    box.style.overflowWrap = "break-word";
  }
}

/**
 * The preview window is locked down (no scripts), so the text is fitted in a
 * hidden copy of the page first and the result is what the preview shows.
 */
export async function fitCertificateHtml(html: string): Promise<string> {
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
    if (!page) return html;
    fitCertificateText(page);
    return `<!DOCTYPE html>\n${page.documentElement.outerHTML}`;
  } finally {
    frame.remove();
  }
}

const UPLOADED_IMAGE = /^\/api\/v1\/certificate-images\//;

async function toDataUrl(src: string): Promise<string> {
  const response = await fetch(src, { credentials: "same-origin" });
  if (!response.ok) throw new Error("An image in this design couldn't be loaded. Try again.");
  const blob = await response.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      resolve(reader.result as string);
    };
    reader.onerror = () => {
      reject(new Error("An image in this design couldn't be loaded. Try again."));
    };
    reader.readAsDataURL(blob);
  });
}

/** Uploaded pictures need a signed-in request, which the locked-down preview can't make. */
export async function embedUploadedImages(
  doc: CertificateDesignDocument,
): Promise<CertificateDesignDocument> {
  const embed = async (src: string) => (UPLOADED_IMAGE.test(src) ? toDataUrl(src) : src);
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
  };
}
