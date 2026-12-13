import { checkCanvasBacking, checkCanvasSize, checkImageSize, maxImagePixels } from './canvas-limits.mjs';
export type MediaOutput = { blob: Blob; name: string; detail: string; before?: Blob; colors?: string[] };
export { maxImagePixels };

export function makeCanvas(width: number, height: number, options?: CanvasRenderingContext2DSettings) {
  checkCanvasSize(width, height);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  checkCanvasBacking(canvas, options);
  return canvas;
}

export async function canvasBlob(canvas: HTMLCanvasElement, type: string, quality = 0.86): Promise<Blob> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
  if (blob?.type === type) return blob;
  if (type === 'image/webp') return (await import('./media-webp')).encodeWebP(canvas, quality);
  throw new Error('This browser cannot export the selected image format.');
}

export function numeric(value: string, name: string, min: number, max: number, integer = false) {
  const number = Number(value);
  if (
    !value.trim() ||
    !Number.isFinite(number) ||
    number < min ||
    number > max ||
    (integer && !Number.isInteger(number))
  )
    throw new Error(
      'Enter ' + name + ' between ' + min + ' and ' + max + (integer ? ' as a whole number.' : '.'),
    );
  return number;
}

export function nameStem(file: File) {
  return (
    file.name
      .replace(/\.[^.]+$/, '')
      .replace(/[\\/:*?"<>|]/g, '-')
      .slice(0, 120) || 'image'
  );
}

export function byteSize(size: number) {
  return size < 1024
    ? size + ' B'
    : (size / 1024).toLocaleString('en', { maximumFractionDigits: 1 }) + ' KiB';
}

export function localImage(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const url = URL.createObjectURL(blob);
    image.onload = () => {
      URL.revokeObjectURL(url);
      try {
        if (blob.type !== 'image/svg+xml') checkImageSize(image.naturalWidth, image.naturalHeight);
      } catch (error) {
        image.removeAttribute('src');
        reject(error);
        return;
      }
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('This browser could not decode this image. Check its format or choose another file.'));
    };
    image.src = url;
  });
}
