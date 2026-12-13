import {
  byteSize,
  canvasBlob,
  localImage,
  makeCanvas,
  nameStem,
  numeric,
  type MediaOutput,
} from './media-common';
import { checkImageSize, maxImageSide } from './canvas-limits.mjs';

type Settings = Record<string, string>;
type Raster = HTMLImageElement | HTMLCanvasElement | ImageBitmap;
const rasterTypes: Record<number, string[]> = {
  20: ['png'],
  31: ['avif'],
  45: ['heic'],
  48: ['jpeg'],
  49: ['png'],
  50: ['webp'],
  51: ['png'],
  52: ['jpeg'],
};

async function imageType(file: File) {
  const bytes = new Uint8Array(await file.slice(0, 64).arrayBuffer());
  const text = String.fromCharCode(...bytes);
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'jpeg';
  if (text.startsWith('\x89PNG\r\n\x1a\n')) return 'png';
  if (text.startsWith('RIFF') && text.slice(8, 12) === 'WEBP') return 'webp';
  if (text.slice(4, 8) === 'ftyp') {
    if (/avif|avis/.test(text.slice(8))) return 'avif';
    if (/heic|heix|hevc|hevx|mif1|msf1/.test(text.slice(8))) return 'heic';
  }
  return '';
}

async function readRaster(file: File, rank: number): Promise<Raster> {
  const kind = await imageType(file);
  if (!(rasterTypes[rank] ?? ['png', 'jpeg', 'webp', 'avif']).includes(kind))
    throw new Error('Choose a file in one of the formats listed above the file picker.');
  if (kind === 'png') {
    // Reject a tiny compressed file with an impossibly large IHDR before decoding.
    const header = new DataView(await file.slice(0, 24).arrayBuffer());
    if (header.byteLength >= 24 && header.getUint32(12) === 0x49484452) {
      const width = header.getUint32(16), height = header.getUint32(20);
      if (rank === 51 && width * height > 1_000_000)
        throw new Error('Trace a PNG up to 1 megapixel. Resize a larger original first.');
      checkImageSize(width, height);
    }
  }
  let image: Raster;
  if (kind === 'heic') {
    const { heicTo } = await import('heic-to/csp');
    image = await heicTo({ blob: file, type: 'bitmap' });
  } else {
    try {
      image = await localImage(new Blob([file], { type: 'image/' + kind }));
    } catch (error) {
      if (kind !== 'avif') throw error;
      image = await (await import('./media-avif')).decodeAvif(file);
    }
  }
  const { width, height } = image;
  try {
    checkImageSize(width, height);
  } catch (error) {
    release(image);
    throw error;
  }
  return image;
}

function release(image: Raster) {
  if ('close' in image) image.close();
  else if (image instanceof HTMLCanvasElement) image.width = image.height = 1;
  else image.removeAttribute('src');
}

async function readSvg(file: File) {
  if (file.size > 1024 * 1024) throw new Error('Choose an SVG of 1 MiB or less.');
  const raw = await file.text();
  const unsupported =
    'Use a standalone SVG with paths, shapes and inline presentation attributes. Remove scripts, embedded images, stylesheets and external references.';
  if (/<!DOCTYPE|<!ENTITY|<\?(?!xml\s)/i.test(raw)) throw new Error(unsupported);
  const doc = new DOMParser().parseFromString(raw, 'image/svg+xml');
  const svg = doc.documentElement;
  const allowed = new Set(
    'svg g defs title desc path rect circle ellipse line polyline polygon text tspan use symbol linearGradient radialGradient stop clipPath mask pattern marker'.split(
      ' ',
    ),
  );
  if (svg.localName !== 'svg' || doc.querySelector('parsererror'))
    throw new Error('Choose a valid SVG document.');
  const all = doc.querySelectorAll('*');
  if (all.length > 5000) throw new Error('Choose an SVG with at most 5,000 elements.');
  for (const el of all) {
    if (el.namespaceURI !== 'http://www.w3.org/2000/svg' || !allowed.has(el.localName))
      throw new Error(unsupported);
    for (const attr of el.attributes) {
      if (attr.namespaceURI === 'http://www.w3.org/2000/xmlns/') continue;
      if (
        /^on/i.test(attr.localName) ||
        attr.localName === 'base' ||
        attr.localName === 'style' ||
        (attr.localName === 'href' && !/^#[\w.:-]+$/.test(attr.value)) ||
        /url\s*\(/i.test(attr.value.replace(/url\(\s*['"]?#[\w.:-]+['"]?\s*\)/gi, '')) ||
        /[\\@]/.test(attr.value)
      )
        throw new Error(unsupported);
    }
  }
  const box = (svg.getAttribute('viewBox') ?? '').trim().split(/[ ,]+/).map(Number);
  if (
    !svg.hasAttribute('width') &&
    !svg.hasAttribute('height') &&
    box.length === 4 &&
    box[2] > 0 &&
    box[3] > 0
  ) {
    svg.setAttribute('width', String(box[2]));
    svg.setAttribute('height', String(box[3]));
  }
  return localImage(new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' }));
}

function draw(image: Raster, width: number, height: number, background?: string) {
  const canvas = makeCanvas(width, height);
  const ctx = canvas.getContext('2d')!;
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, width, height);
  }
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, 0, 0, width, height);
  return canvas;
}

function palette(image: Raster, count: number) {
  const factor = Math.min(1, 256 / Math.max(image.width, image.height));
  const canvas = draw(
    image,
    Math.max(1, Math.round(image.width * factor)),
    Math.max(1, Math.round(image.height * factor)),
  );
  const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
  const bins = new Map<number, number[]>();
  for (let i = 0; i < data.length; i += 4) {
    if (!data[i + 3]) continue;
    const weight = data[i + 3] / 255;
    const key = (data[i] >> 4) * 256 + (data[i + 1] >> 4) * 16 + (data[i + 2] >> 4);
    const bin = bins.get(key) ?? [0, 0, 0, 0];
    for (let c = 0; c < 3; c++) bin[c] += data[i + c] * weight;
    bin[3] += weight;
    bins.set(key, bin);
  }
  const colors = [...bins.values()]
    .sort((a, b) => b[3] - a[3])
    .slice(0, count)
    .map(
      (bin) =>
        '#' +
        bin
          .slice(0, 3)
          .map((c) =>
            Math.round(c / bin[3])
              .toString(16)
              .padStart(2, '0'),
          )
          .join(''),
    );
  if (!colors.length)
    throw new Error('The image is entirely transparent. Choose an image with visible colours.');
  return colors;
}

async function favicon(image: Raster, stem: string): Promise<MediaOutput> {
  const { zipSync } = await import('fflate');
  const files: Record<string, Uint8Array> = {};
  for (const size of [16, 32, 48, 180, 192, 512]) {
    const canvas = makeCanvas(size, size);
    const scale = size / Math.max(image.width, image.height);
    const width = image.width * scale,
      height = image.height * scale;
    canvas.getContext('2d')!.drawImage(image, (size - width) / 2, (size - height) / 2, width, height);
    files['icon-' + size + '.png'] = new Uint8Array(
      await (await canvasBlob(canvas, 'image/png')).arrayBuffer(),
    );
  }
  const sizes = [16, 32, 48];
  const header = new Uint8Array(6 + sizes.length * 16);
  const view = new DataView(header.buffer);
  view.setUint16(2, 1, true);
  view.setUint16(4, sizes.length, true);
  let offset = header.length;
  for (const [i, size] of sizes.entries()) {
    const pos = 6 + i * 16,
      png = files['icon-' + size + '.png'];
    header[pos] = header[pos + 1] = size;
    view.setUint16(pos + 4, 1, true);
    view.setUint16(pos + 6, 32, true);
    view.setUint32(pos + 8, png.length, true);
    view.setUint32(pos + 12, offset, true);
    offset += png.length;
  }
  const ico = new Uint8Array(offset);
  ico.set(header);
  offset = header.length;
  for (const size of sizes) {
    const png = files['icon-' + size + '.png'];
    ico.set(png, offset);
    offset += png.length;
  }
  files['favicon.ico'] = ico;
  return {
    blob: new Blob([zipSync(files, { level: 0 })], { type: 'application/zip' }),
    name: stem + '-icons.zip',
    detail: 'Six square PNGs (16–512 px) and a three-size favicon.ico.',
  };
}

async function stitch(files: File[], settings: Settings, signal: AbortSignal): Promise<MediaOutput> {
  const across = settings.direction !== 'vertical';
  const size = numeric(settings.edge, 'the common edge size', 1, 4096, true);
  const gap = numeric(settings.gap, 'the gap in pixels', 0, 512, true);
  if (files.length < 2) throw new Error('Choose at least two JPEGs to join.');
  const shapes: { width: number; height: number }[] = [];
  for (const file of files) {
    signal.throwIfAborted();
    const img = await readRaster(file, 52);
    const scale = size / (across ? img.height : img.width);
    shapes.push({
      width: Math.max(1, Math.round(img.width * scale)),
      height: Math.max(1, Math.round(img.height * scale)),
    });
    release(img);
  }
  const length =
    shapes.reduce((sum, shape) => sum + (across ? shape.width : shape.height), 0) + (files.length - 1) * gap;
  const canvas = makeCanvas(across ? length : size, across ? size : length);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = settings.background;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  let pos = 0;
  for (const [index, file] of files.entries()) {
    signal.throwIfAborted();
    const img = await readRaster(file, 52);
    const { width, height } = shapes[index];
    try {
      ctx.drawImage(img, across ? pos : 0, across ? 0 : pos, width, height);
      pos += gap + (across ? width : height);
    } finally { release(img); }
  }
  return {
    blob: await canvasBlob(canvas, 'image/jpeg', 0.93),
    name: 'joined-photos.jpg',
    detail: canvas.width + ' × ' + canvas.height + ' px',
  };
}

export async function processImages(
  rank: number,
  files: File[],
  settings: Settings,
  logo: File | undefined,
  signal: AbortSignal,
) {
  if (rank === 52) return [await stitch(files, settings, signal)];
  const output: MediaOutput[] = [];
  const mark = rank === 22 && logo ? await readRaster(logo, 22) : null;
  try {
    for (const file of files) {
      signal.throwIfAborted();
      const img = rank === 9 ? await readSvg(file) : await readRaster(file, rank);
      let canvas: HTMLCanvasElement | undefined;
      try {
        const stem = nameStem(file);
        if (rank === 59) {
          output.push(await favicon(img, stem));
          continue;
        }
        if (rank === 34) {
          const colors = palette(img, numeric(settings.colors, 'the colour count', 2, 16, true));
          output.push({
            blob: new Blob([JSON.stringify({ colors }, null, 2)], { type: 'application/json' }),
            name: stem + '-palette.json',
            colors,
            detail: 'Dominant visible colours in sRGB.',
          });
          continue;
        }
        let width = img.width,
          height = img.height;
        if (rank === 5 || rank === 9) {
          width = numeric(settings.width, 'the width', 1, maxImageSide, true);
          height =
            settings.height && !settings.proportional
              ? numeric(settings.height, 'the height', 1, maxImageSide, true)
              : Math.max(1, Math.round((img.height * width) / img.width));
        }
        if (rank === 51 && width * height > 1_000_000)
          throw new Error('Trace a PNG up to 1 megapixel. Resize a larger original first.');
        // A resized JPEG stays a JPEG. The other formats may hold transparency, which PNG keeps.
        const keepsJpeg = rank === 5 && (await imageType(file)) === 'jpeg';
        const type = [20, 21, 22, 31, 45].includes(rank) || keepsJpeg
          ? 'image/jpeg'
          : rank === 49
            ? 'image/webp'
            : 'image/png';
        canvas = draw(
          img,
          width,
          height,
          type === 'image/jpeg' ? settings.background || '#ffffff' : undefined,
        );
        const ctx = canvas.getContext('2d')!;
        if (rank === 51) {
          const { default: tracer } = await import('imagetracerjs');
          const svg = tracer.imagedataToSVG(ctx.getImageData(0, 0, width, height), {
            numberofcolors: numeric(settings.colors, 'the colour count', 2, 16, true),
            pathomit: 0,
            desc: false,
          });
          output.push({
            blob: new Blob([svg], { type: 'image/svg+xml' }),
            name: stem + '-traced.svg',
            detail: width + ' × ' + height + ' px · vector paths',
            before: file,
          });
          continue;
        }
        if (rank === 22) {
          const pad = numeric(settings.margin, 'the watermark margin', 0, 1024, true);
          if (2 * pad >= Math.min(width, height)) throw new Error('Use a smaller margin for this photo.');
          ctx.globalAlpha = numeric(settings.opacity, 'opacity', 1, 100) / 100;
          if (mark) {
            const scale = Math.min(
              ((width - 2 * pad) * 0.32) / mark.width,
              ((height - 2 * pad) * 0.28) / mark.height,
            );
            ctx.drawImage(
              mark,
              width - pad - mark.width * scale,
              height - pad - mark.height * scale,
              mark.width * scale,
              mark.height * scale,
            );
          } else {
            const text = settings.caption.trim();
            if (!text) throw new Error('Enter a watermark caption or choose a logo.');
            const fontSize = Math.max(1, Math.min(height - 2 * pad, Math.round(width / 17)));
            ctx.font = '600 ' + fontSize + 'px sans-serif';
            ctx.textAlign = 'right';
            ctx.textBaseline = 'bottom';
            ctx.lineWidth = Math.max(1, fontSize * 0.1);
            ctx.strokeStyle = '#222';
            ctx.fillStyle = '#fff';
            ctx.strokeText(text, width - pad, height - pad, width - 2 * pad);
            ctx.fillText(text, width - pad, height - pad, width - 2 * pad);
          }
        }
        const quality = settings.quality ? numeric(settings.quality, 'quality', 1, 100, true) / 100 : 0.9;
        const blob = await canvasBlob(canvas, type, quality);
        // Large comparison previews must not retain another full-resolution PNG.
        let before: Blob | undefined;
        if ([31, 45].includes(rank) || (rank === 21 && img instanceof HTMLCanvasElement)) {
          const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
          const preview = draw(img, Math.max(1, Math.round(img.width * scale)), Math.max(1, Math.round(img.height * scale)));
          try { before = await canvasBlob(preview, 'image/png'); }
          finally { release(preview); }
        } else if ([21, 49].includes(rank)) before = file;
        output.push({
          blob,
          name:
            stem +
            '-' +
            ({ 5: 'resized', 9: 'rendered', 21: 'compressed', 22: 'marked' }[rank] ?? 'converted') +
            '.' +
            (type === 'image/jpeg' ? 'jpg' : type.split('/')[1]),
          detail:
            width +
            ' × ' +
            height +
            ' px · ' +
            byteSize(file.size) +
            ' original → ' +
            byteSize(blob.size) +
            ' output',
          before,
        });
      } finally {
        if (canvas) release(canvas);
        release(img);
      }
    }
    return output;
  } finally {
    if (mark) release(mark);
  }
}
