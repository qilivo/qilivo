import decode, { init } from '@jsquash/avif/decode.js';
import decoder from '@jsquash/avif/codec/dec/avif_dec.wasm?url';
import { makeCanvas } from './media-common';

let ready: Promise<void> | undefined;
export async function decodeAvif(file: File) {
  ready ??= init({ locateFile: () => decoder });
  await ready;
  const pixels = await decode(await file.arrayBuffer());
  if (!pixels) throw new Error('The AVIF image could not be decoded.');
  const canvas = makeCanvas(pixels.width, pixels.height);
  canvas.getContext('2d')!.putImageData(pixels, 0, 0);
  return canvas;
}
