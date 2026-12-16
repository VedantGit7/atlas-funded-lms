type Box = { x: number; y: number; width: number; height: number };

/** Enough to tell dark from light, and quick to read. */
const SAMPLE_WIDTH = 160;

/** Below this, white words are easier to read than dark ones. */
const DARK = 0.18;

const linear = (value: number) => {
  const part = value / 255;
  return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
};

/** How light a part of some pixels is, from 0 (black) to 1 (white). */
export function shadeOf(
  pixels: { data: ArrayLike<number>; width: number; height: number },
  box: Box,
): number {
  const left = Math.max(0, Math.floor(box.x));
  const top = Math.max(0, Math.floor(box.y));
  const right = Math.min(pixels.width, Math.max(left + 1, Math.ceil(box.x + box.width)));
  const bottom = Math.min(pixels.height, Math.max(top + 1, Math.ceil(box.y + box.height)));
  let total = 0;
  let count = 0;
  for (let y = top; y < bottom; y += 1) {
    for (let x = left; x < right; x += 1) {
      const at = (y * pixels.width + x) * 4;
      total +=
        0.2126 * linear(pixels.data[at] ?? 255) +
        0.7152 * linear(pixels.data[at + 1] ?? 255) +
        0.0722 * linear(pixels.data[at + 2] ?? 255);
      count += 1;
    }
  }
  return count > 0 ? total / count : 1;
}

/** Says whether a place on the page (in CSS pixels) is dark, going by its picture. */
export async function readPictureShade(
  picture: string,
  page: { width: number; height: number },
): Promise<(box: Box) => boolean> {
  const image = new Image();
  image.src = picture;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = SAMPLE_WIDTH;
  canvas.height = Math.max(1, Math.round((SAMPLE_WIDTH * page.height) / page.width));
  const context = canvas.getContext("2d");
  if (!context) return () => false;
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  const scale = SAMPLE_WIDTH / page.width;
  return (box) =>
    shadeOf(pixels, {
      x: box.x * scale,
      y: box.y * scale,
      width: box.width * scale,
      height: box.height * scale,
    }) < DARK;
}
