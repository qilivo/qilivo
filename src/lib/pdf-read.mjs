import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

import { checkImageSize, checkCanvasBacking } from './canvas-limits.mjs';

GlobalWorkerOptions.workerSrc = workerUrl;
export const MAX_PIXELS = 18_000_000;

export async function reader(bytes) {
  const task = getDocument({ data: bytes.slice(), isEvalSupported: false, enableXfa: false,
    cMapUrl: '/pdf-assets/cmaps/', cMapPacked: true, standardFontDataUrl: '/pdf-assets/standard_fonts/',
    wasmUrl: '/pdf-assets/wasm/', iccUrl: '/pdf-assets/iccs/', useSystemFonts: true });
  try { return await task.promise; } catch (error) { await task.destroy(); throw error; }
}

export async function raster(pdf, pageNumber, scale, limit = MAX_PIXELS) {
  const page = await pdf.getPage(pageNumber);
  const viewport = page.getViewport({scale});
  const canvas = document.createElement('canvas');
  const width = Math.ceil(viewport.width), height = Math.ceil(viewport.height);
  if (width * height > limit || Math.max(width, height) > 16384)
    throw new Error('This page is too large to render at this resolution. Choose a lower DPI or a smaller page.');
  canvas.width = width;
  canvas.height = height;
  const task = page.render({ canvas, viewport, background: 'white' });
  await task.promise;
  return {canvas, viewport};
}

export async function imageBytes(canvas, type = 'image/png', quality = .94) {
  const blob = await new Promise((ok, fail) => canvas.toBlob(value => value ? ok(value) : fail(new Error('Image export failed.')), type, quality));
  return new Uint8Array(await blob.arrayBuffer());
}

export async function textItems(pdf, number) {
  const page = await pdf.getPage(number);
  const content = await page.getTextContent();
  return content.items.filter(item => 'str' in item && item.str.trim());
}

export async function pageText(pdf, number) {
  const items = await textItems(pdf, number);
  let text = '', previous;
  for (const item of items) {
    const newline = previous && (previous.hasEOL || Math.abs(previous.transform[5] - item.transform[5]) > Math.max(2, item.height * .55));
    text += (text ? (newline ? '\n' : ' ') : '') + item.str;
    previous = item;
  }
  return text;
}

export function pageList(text, count, {allowDuplicates = false} = {}) {
  if (!text.trim()) return Array.from({length:count}, (_, index) => index + 1);
  const output = [], used = new Set();
  for (const part of text.split(',')) {
    const match = /^\s*(\d+)(?:\s*-\s*(\d+))?\s*$/.exec(part);
    if (!match) throw new Error('Use page numbers or ranges, such as 1, 3-5.');
    const first = Number(match[1]), last = Number(match[2] ?? match[1]);
    if (first < 1 || last > count || first > last) throw new Error('Choose pages from 1 to ' + count + ' in ascending ranges.');
    for (let page = first; page <= last; page++) {
      if (!allowDuplicates && used.has(page)) throw new Error('Page ' + page + ' appears twice.');
      used.add(page);
      output.push(page);
    }
  }
  return output;
}

// Positions start at the bottom left of the visible, rotated crop box.
export function visiblePage(page) {
  const {x,y,width:w,height:h} = page.getCropBox();
  const angle = ((page.getRotation().angle % 360) + 360) % 360;
  switch (angle) {
    case 90: return {width:h,height:w,angle,point:(u,v) => ({x:x+w-v,y:y+u})};
    case 180:return {width:w,height:h,angle,point:(u,v) => ({x:x+w-u,y:y+h-v})};
    case 270:return {width:h,height:w,angle,point:(u,v) => ({x:x+v,y:y+h-u})};
    default:return {width:w,height:h,angle,point:(u,v) => ({x:x+u,y:y+v})};
  }
}

// Text recognition and signatures keep the 18 megapixel limit. Photos for a PDF may be as
// large as the browser can draw.
export async function openImage(file, large = false) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const width = image.naturalWidth, height = image.naturalHeight;
    if (!width || !height || (!large && width * height > MAX_PIXELS)) throw new Error('Choose an image with at most 18 megapixels.');
    checkImageSize(width, height);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    checkCanvasBacking(canvas);
    canvas.getContext('2d').drawImage(image, 0, 0);
    return canvas;
  } finally { URL.revokeObjectURL(url); }
}
