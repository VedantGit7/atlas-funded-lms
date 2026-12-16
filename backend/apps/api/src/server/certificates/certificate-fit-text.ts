/**
 * Runs inside the certificate page (the PDF worker's browser, or a downloaded
 * HTML copy), where real font widths are known. Each `data-fit` box takes the
 * largest size, up to the designed one, at which its text fits: no line wider
 * than the box and no line below it. One line never shrinks just because its
 * box is a little shallow. Stops at a third of the designed size.
 *
 * Text is measured again once the design's own fonts have loaded, since before
 * that the browser measures a stand-in. `certificateReady` settles after that
 * second pass, and the PDF maker waits for it.
 *
 * The designer's preview does the same in fit-certificate-text.ts: keep the
 * two in step.
 */
export const CERTIFICATE_FIT_TEXT_SCRIPT = `
function fitCertificateText() {
  document.querySelectorAll("[data-fit]").forEach(function (box) {
    box.style.fontSize = box.dataset.designedSize || box.style.fontSize;
    box.dataset.designedSize = box.style.fontSize;
    var style = getComputedStyle(box);
    var designed = parseFloat(style.fontSize);
    var ratio = parseFloat(style.lineHeight) / designed || 1.2;
    var size = designed;
    box.style.overflowWrap = "normal";
    function overflows() {
      var room = Math.max(box.clientHeight + size * 0.15, size * (ratio + 0.35));
      return box.scrollWidth > box.clientWidth + 1 || box.scrollHeight > room;
    }
    while (size > designed / 3 && overflows()) {
      size -= 0.5;
      box.style.fontSize = size + "px";
    }
    box.style.overflowWrap = "break-word";
  });
}
fitCertificateText();
window.certificateReady = Promise.all(
  Array.from(document.fonts, function (font) {
    return font.load().catch(function () {});
  })
).then(fitCertificateText);
`;
