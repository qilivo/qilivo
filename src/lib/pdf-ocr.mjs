import { createWorker } from 'tesseract.js';
import { beginText, endText, setFontAndSize, setTextRenderingMode, TextRenderingMode,
  setCharacterSqueeze, setTextMatrix, showText, pushGraphicsState, popGraphicsState } from 'pdf-lib';
import { visiblePage } from './pdf-read.mjs';

export async function ocrWorker(language, progress) {
  if (!['eng','spa'].includes(language)) throw new Error('Choose English or Spanish.');
  const path = new URL('/pdf-assets/ocr/', location.href).href;
  return createWorker(language, 1, {
    workerPath: path + 'worker.min.js', corePath: path + 'tesseract-core-lstm.wasm.js',
    langPath: path, cacheMethod: 'none', workerBlobURL: false,
    logger: event => { if (event.status === 'recognizing text') progress('Recognizing text · ' + Math.round(event.progress * 100) + '%'); },
  });
}

export function addWords(page, font, data, canvas) {
  const frame = visiblePage(page);
  const key = page.node.newFontDictionary(font.name, font.ref);
  const angle = frame.angle * Math.PI / 180;
  const cosine = Math.round(Math.cos(angle)), sine = Math.round(Math.sin(angle));
  let count = 0;
  for (const block of data.blocks ?? []) for (const para of block.paragraphs) for (const line of para.lines) {
    for (const {text,bbox} of line.words) {
      if (!text.trim()) continue;
      let encoded;
      try { encoded = font.encodeText(text); }
      catch { throw new Error('A recognized word uses a character outside the supported Western European alphabet. Use Image to Text to review that text.'); }
      const width = (bbox.x1 - bbox.x0) * frame.width / canvas.width;
      const height = (bbox.y1 - bbox.y0) * frame.height / canvas.height;
      const unitWidth = font.widthOfTextAtSize(text, 1);
      if (!width || !height || !unitWidth) continue;
      const size = height / font.heightAtSize(1, {descender:false});
      const {x,y} = frame.point(bbox.x0 * frame.width / canvas.width, frame.height * (1 - bbox.y1 / canvas.height));
      page.pushOperators(pushGraphicsState(), beginText(), setFontAndSize(key,size),
        setTextRenderingMode(TextRenderingMode.Invisible), setCharacterSqueeze(100 * width / (unitWidth * size)),
        setTextMatrix(cosine,sine,-sine,cosine,x,y), showText(encoded), endText(), popGraphicsState());
      count++;
    }
  }
  return count;
}
