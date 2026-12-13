import { message } from './ui-language.mjs';

export const maxImageSide = 16384;
export const maxImagePixels = 50_000_000;
const smallCanvasPixels = 16_000_000;
const deviceLimit = message('This device can process images up to 16 megapixels. Choose a smaller image or use a desktop browser.');

// Avoid allocating an extra 200 MB canvas just to test the capabilities of a
// device. Large outputs are checked on the actual target before any drawing.
function checkSize(width, height, message) {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1 ||
      width > maxImageSide || height > maxImageSide || width * height > maxImagePixels) {
    throw new Error(message);
  }
  if (width * height <= smallCanvasPixels) return;
  const nav = globalThis.navigator;
  const memory = nav?.deviceMemory;
  if (memory < 4 || (memory == null && nav?.maxTouchPoints > 1)) throw new Error(deviceLimit);
}

export function checkImageSize(width, height) {
  checkSize(width, height, message('Choose an image up to 16,384 pixels per side and 50 megapixels.'));
}

export function checkCanvasSize(width, height) {
  checkSize(width, height, message('Choose dimensions up to 16,384 pixels per side and 50 megapixels in total.'));
}

export function checkCanvasBacking(canvas, options) {
  const { width, height } = canvas;
  if (width * height <= smallCanvasPixels) return;
  try {
    const ctx = canvas.getContext('2d', options);
    ctx.fillRect(width - 1, height - 1, 1, 1);
    if (ctx.getImageData(width - 1, height - 1, 1, 1).data[3] !== 255) throw new Error(deviceLimit);
    ctx.clearRect(width - 1, height - 1, 1, 1);
  } catch {
    canvas.width = canvas.height = 1;
    throw new Error(deviceLimit);
  }
}
