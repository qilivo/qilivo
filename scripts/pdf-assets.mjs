import { cp, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

const source = resolve('node_modules/pdfjs-dist');
const destination = resolve('public/pdf-assets');
await mkdir(destination, { recursive: true });
for (const folder of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
  await cp(resolve(source, folder), resolve(destination, folder), { recursive: true });
}
await cp(resolve(source, 'LICENSE'), resolve(destination, 'PDF.js-LICENSE'));
const ocr = resolve(destination, 'ocr');
await mkdir(ocr, {recursive: true});
for (const name of ['worker.min.js', 'worker.min.js.LICENSE.txt']) {
  await cp(resolve('node_modules/tesseract.js/dist', name), resolve(ocr, name));
}
for (const name of ['tesseract-core-lstm.wasm.js', 'LICENSE']) {
  await cp(resolve('node_modules/tesseract.js-core', name), resolve(ocr, name));
}
await cp(resolve('node_modules/tesseract.js/LICENSE.md'), resolve(ocr, 'Tesseract.js-LICENSE.md'));
for (const language of ['eng', 'spa']) {
  const name = language + '.traineddata.gz';
  await cp(resolve('node_modules/@tesseract.js-data', language, '4.0.0_best_int', name), resolve(ocr, name));
}
