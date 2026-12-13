import encode, { init } from '@jsquash/webp/encode.js';
import regular from '@jsquash/webp/codec/enc/webp_enc.wasm?url';
import simd from '@jsquash/webp/codec/enc/webp_enc_simd.wasm?url';

let ready: ReturnType<typeof init> | undefined;
export async function encodeWebP(canvas: HTMLCanvasElement, quality: number) {
  ready ??= init({ locateFile: (path: string) => (path.includes('simd') ? simd : regular) });
  await ready;
  const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
  return new Blob([await encode(pixels, { quality: Math.round(quality * 100) })], { type: 'image/webp' });
}
