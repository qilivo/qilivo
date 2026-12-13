import {
  PDFDocument,
  PDFName,
  PDFTextField,
  PDFCheckBox,
  PDFDropdown,
  PDFOptionList,
  PDFRadioGroup,
  PDFHexString,
  degrees,
  rgb,
} from 'pdf-lib';
import { OPS, ImageKind } from 'pdfjs-dist/build/pdf.mjs';
import { reader, raster, imageBytes, pageList, pageText } from './pdf-read.mjs';
import { fileStem, textFile } from './remaining-office-docs.mjs';
import Papa from 'papaparse';
import { formulaRisk } from './csv-safety.mjs';
import { fontFor, beyondWestern, assertShown } from './pdf-fonts.mjs';

const load = (bytes) => PDFDocument.load(bytes, { updateMetadata: false });
const create = () => PDFDocument.create({ updateMetadata: false });
const pdfOut = async (name, doc) =>
  textFile(name, await doc.save({ updateFieldAppearances: false }), 'application/pdf');
const safeName = (name) =>
  String(name || 'file')
    .replace(/.*[/\\]/, '')
    .replace(/[<>:"|?*\x00-\x1f]/g, '_')
    .slice(0, 150) || 'file';
const between = (v, min, max, name) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max)
    throw Error(name + ' must be between ' + min + ' and ' + max + '.');
  return n;
};
function countPages(n, limit = 100) {
  if (!n || n > limit) throw Error('Choose a document with up to ' + limit + ' pages.');
}
async function withPdf(bytes, fn) {
  const pdf = await reader(bytes);
  try {
    return await fn(pdf);
  } finally {
    await pdf.loadingTask.destroy();
  }
}
const csv = (rows) => Papa.unparse(rows, { newline: '\r\n', escapeFormulae: formulaRisk });
const isImageOp = (fn) =>
  [
    OPS.paintImageXObject,
    OPS.paintImageXObjectRepeat,
    OPS.paintInlineImageXObject,
    OPS.paintInlineImageXObjectGroup,
  ].includes(fn);
async function imagesIn(reader) {
  countPages(reader.numPages, 60);
  const result = [];
  for (let i = 1; i <= reader.numPages; i++) {
    const page = await reader.getPage(i),
      list = await page.getOperatorList(),
      seen = new Set();
    for (let j = 0; j < list.fnArray.length; j++) {
      if (!isImageOp(list.fnArray[j])) continue;
      const value = list.argsArray[j][0];
      if (seen.has(value)) continue;
      seen.add(value);
      const img =
        typeof value === 'string'
          ? await new Promise((ok) => (value.startsWith('g_') ? page.commonObjs : page.objs).get(value, ok))
          : value;
      const w = img?.width,
        h = img?.height;
      if (!w || !h) continue;
      if (result.length >= 150 || result.reduce((n, r) => n + r.width * r.height, 0) + w * h > 36_000_000)
        throw Error('Choose a PDF with fewer than 150 images and 36 megapixels of embedded raster data.');
      result.push({ page: i, width: w, height: h, img });
    }
  }
  return result;
}
async function embeddedPng(image) {
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const ctx = canvas.getContext('2d');
  if (image.img.bitmap) ctx.drawImage(image.img.bitmap, 0, 0);
  else if (image.img.data) {
    const { data, kind } = image.img;
    const out = ctx.createImageData(canvas.width, canvas.height);
    const dest = out.data;
    if (kind === ImageKind.RGBA_32BPP) dest.set(data);
    else if (kind === ImageKind.RGB_24BPP)
      for (let i = 0, j = 0; i < data.length; i += 3, j += 4) {
        dest[j] = data[i];
        dest[j + 1] = data[i + 1];
        dest[j + 2] = data[i + 2];
        dest[j + 3] = 255;
      }
    else if (kind === ImageKind.GRAYSCALE_1BPP)
      for (let y = 0; y < canvas.height; y++)
        for (let x = 0; x < canvas.width; x++) {
          const v = ((data[y * Math.ceil(canvas.width / 8) + (x >> 3)] >> (7 - (x % 8))) & 1) * 255;
          const j = (y * canvas.width + x) * 4;
          dest.set([v, v, v, 255], j);
        }
    else throw Error('This embedded image encoding cannot be exported.');
    ctx.putImageData(out, 0, 0);
  } else throw Error('The embedded image could not be decoded.');
  const bytes = await imageBytes(canvas);
  canvas.width = 0;
  return bytes;
}
function fieldInfo(doc) {
  return doc
    .getForm()
    .getFields()
    .map((f) => {
      const base = { name: f.getName(), readonly: f.isReadOnly() };
      if (f instanceof PDFTextField) {
        const value = f.getText() || '';
        return { ...base, kind: 'text', value, multiline: f.isMultiline() || /[\r\n]/.test(value), password: f.isPassword() };
      }
      if (f instanceof PDFCheckBox) return { ...base, kind: 'checkbox', value: f.isChecked() };
      if (f instanceof PDFDropdown || f instanceof PDFOptionList || f instanceof PDFRadioGroup)
        return { ...base, kind: 'select', options: f.getOptions(), value: [f.getSelected()].flat()[0] || '' };
      return { ...base, kind: 'unsupported' };
    });
}
async function outlines(pdf) {
  const roots = (await pdf.getOutline()) || [],
    entries = [];
  async function visit(list, depth) {
    if (depth > 30 || entries.length > 2000) throw Error('The current outline is too deeply nested.');
    for (const row of list) {
      let dest = row.dest;
      if (typeof dest === 'string') dest = await pdf.getDestination(dest);
      if (Array.isArray(dest)) {
        const n = typeof dest[0] === 'number' ? dest[0] : await pdf.getPageIndex(dest[0]);
        entries.push(n + 1 + ' | ' + row.title.replace(/[\r\n]/g, ' '));
      }
      await visit(row.items || [], depth + 1);
    }
  }
  await visit(roots, 0);
  return entries.join('\n');
}
function setOutline(doc, entries) {
  doc.catalog.delete(PDFName.of('Outlines'));
  if (!entries.length) return;
  const ctx = doc.context,
    parents = ctx.obj({ Type: 'Outlines', Count: entries.length }),
    parent = ctx.register(parents);
  const nodes = entries.map(({ name, index }) =>
    ctx.obj({
      Title: PDFHexString.fromText(name),
      Parent: parent,
      Dest: [doc.getPage(index).ref, PDFName.of('Fit')],
    }),
  );
  const refs = nodes.map((obj) => ctx.register(obj));
  nodes.forEach((node, i) => {
    if (i) node.set(PDFName.of('Prev'), refs[i - 1]);
    if (i + 1 < refs.length) node.set(PDFName.of('Next'), refs[i + 1]);
  });
  parents.set(PDFName.of('First'), refs[0]);
  parents.set(PDFName.of('Last'), refs.at(-1));
  doc.catalog.set(PDFName.of('Outlines'), parent);
}
export async function pdfSetup(rank, file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (rank === 68) {
    const doc = await load(bytes);
    const fields = fieldInfo(doc);
    if (!fields.some((f) => !f.readonly && f.kind !== 'unsupported'))
      throw Error('This PDF has no supported editable AcroForm fields.');
    return { fields };
  }
  return withPdf(bytes, async (pdf) => {
    if (rank === 108) {
      const records = await pdf.getAttachments();
      return { choices: Array.from(records || [], ([id, record]) => ({ id, label: record.filename || id })) };
    }
    if (rank === 69) {
      return {
        choices: (await imagesIn(pdf)).map((x, i) => ({
          id: String(i),
          label: 'Page ' + x.page + ' · ' + x.width + ' × ' + x.height + ' px',
        })),
      };
    }
    if (rank === 120) return { value: await outlines(pdf) };
    if (rank === 99) return { value: await statementTable(pdf) };
    return {};
  });
}
const date = '(?:\\d{4}-\\d{2}-\\d{2}|\\d{1,2}[/.-]\\d{1,2}[/.-]\\d{2,4})',
  money = '[+-]?(?:\\d{1,3}(?:,\\d{3})+|\\d+)\\.\\d{2}';
async function statementTable(pdf) {
  const rows = [['Date', 'Description', 'Signed amount', 'Balance']];
  countPages(pdf.numPages, 60);
  const pattern = new RegExp('^(' + date + ')\\s+(.+?)\\s+(' + money + ')\\s+(' + money + ')$');
  for (let n = 1; n <= pdf.numPages; n++)
    for (const line of (await pageText(pdf, n)).split(/\n/)) {
      const m = pattern.exec(line.trim());
      if (m) rows.push([m[1], m[2], m[3].replace(/,/g, ''), m[4].replace(/,/g, '')]);
    }
  if (rows.length === 1)
    throw Error(
      'No supported rows found. Use a text statement with date, description, signed amount and balance on each line.',
    );
  return Papa.unparse(rows, { delimiter: '\t', newline: '\n' });
}
function statementCsv(value) {
  const parsed = Papa.parse(value, { delimiter: '\t', skipEmptyLines: true });
  if (parsed.errors.length || parsed.data.length < 2) throw Error('Review the transaction rows first.');
  const out = [['Date', 'Description', 'Signed amount', 'Balance', 'Balance check']];
  let previous,
    issues = 0;
  const cents = (s) => {
    if (!/^[+-]?\d{1,15}\.\d{2}$/.test(s))
      throw Error('Amounts and balances must have exactly two decimal places.');
    return BigInt(s.replace('.', ''));
  };
  for (const row of parsed.data.slice(1)) {
    if (row.length !== 4 || !new RegExp('^' + date + '$').test(row[0]))
      throw Error('Each reviewed row needs a date, description, signed amount and balance.');
    const amount = cents(row[2]),
      balance = cents(row[3]);
    const status =
      previous === undefined
        ? 'Opening balance unavailable'
        : previous + amount === balance
          ? 'OK'
          : 'Mismatch';
    if (status === 'Mismatch') issues++;
    out.push([...row, status]);
    previous = balance;
  }
  return {
    files: [textFile('transactions.csv', csv(out), 'text/csv;charset=utf-8')],
    report: out.length - 1 + ' transactions. ' + issues + ' running-balance discrepancies.',
  };
}
async function rebuild(file, opts, rank) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  return withPdf(bytes, async (pdf) => {
    countPages(pdf.numPages, 60);
    const doc = await create(),
      redacting = rank !== 125;
    const target = new Set(redacting ? pageList(opts.pages || '', pdf.numPages) : []);
    const box = redacting
      ? ['x', 'y', 'width', 'height'].map((k) =>
          between(opts[k], k === 'width' || k === 'height' ? 0.01 : 0, 100, k),
        )
      : null;
    if (box && (box[0] + box[2] > 100 || box[1] + box[3] > 100))
      throw Error('The redaction area must fit inside the page.');
    const dpi = redacting ? 144 : between(opts.dpi, 36, 180, 'Resolution'),
      quality = redacting ? 0.92 : between(opts.quality, 10, 95, 'Quality') / 100;
    for (let i = 1; i <= pdf.numPages; i++) {
      const { canvas, viewport } = await raster(pdf, i, dpi / 72);
      if (target.has(i)) {
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#000';
        const x = Math.floor((canvas.width * box[0]) / 100),
          y = Math.floor((canvas.height * box[1]) / 100);
        ctx.fillRect(
          x,
          y,
          Math.ceil((canvas.width * (box[0] + box[2])) / 100) - x,
          Math.ceil((canvas.height * (box[1] + box[3])) / 100) - y,
        );
      }
      const embed = await doc.embedJpg(await imageBytes(canvas, 'image/jpeg', quality));
      const page = doc.addPage([(viewport.width * 72) / dpi, (viewport.height * 72) / dpi]);
      page.drawImage(embed, { x: 0, y: 0, width: page.getWidth(), height: page.getHeight() });
      canvas.width = canvas.height = 0;
    }
    const name = rank === 182 ? 'release-copy.pdf' : fileStem(file.name) + (redacting ? '-redacted.pdf' : '-compressed.pdf');
    const result = await pdfOut(name, doc);
    if (!redacting && result.blob.size >= file.size)
      return {
        report:
          'The original is already smaller at these settings. Original: ' +
          file.size +
          ' bytes. Rebuilt: ' +
          result.blob.size +
          ' bytes.',
        files: [textFile(fileStem(file.name) + '-smallest.pdf', file, 'application/pdf')],
      };
    if (redacting)
      await withPdf(new Uint8Array(await result.blob.arrayBuffer()), async (checked) => {
        if ((await checked.getAttachments())?.size) throw Error('The new document contains attachments.');
        for (let i = 1; i <= checked.numPages; i++)
          if ((await pageText(checked, i)).trim())
            throw Error('The new document still contains a text layer.');
      });
    return {
      files: [result],
      report: redacting
        ? 'Reopened the redacted copy. Original text layers and embedded attachments: 0. Inspect the visible pages before sharing.'
        : 'Original: ' + file.size + ' bytes. Compressed: ' + result.blob.size + ' bytes.',
    };
  });
}
async function bundle(files) {
  const doc = await create(),
    // File names may use any alphabet. Latin, Greek and Cyrillic names are printed as
    // they are; a character outside the bundled font is shown as a question mark.
    { font, shows } = await fontFor(doc, 'Contents 0123456789–' + files.map((file) => file.name).join(''), { lenient: true }),
    identifier = (name) => Array.from(name.replace(/[\x00-\x1f\x7f]/g, ' '), (symbol) => (shows(symbol) ? symbol : '?')).join(''),
    contents = doc.addPage([595, 842]);
  contents.drawText('Contents', { x: 40, y: 790, size: 24, font });
  const log = [['Source file', 'First bundle page', 'Last bundle page', 'SHA-256']],
    bookmarks = [{ name: 'Contents', index: 0 }];
  let next = 2;
  for (const [i, file] of files.entries()) {
    const bytes = new Uint8Array(await file.arrayBuffer()),
      src = await load(bytes);
    countPages(src.getPageCount(), 300);
    if (doc.getPageCount() + src.getPageCount() > 500) throw Error('Choose fewer than 500 pages in total.');
    bookmarks.push({ name: file.name, index: doc.getPageCount() });
    const pages = await doc.copyPages(src, src.getPageIndices());
    for (const page of pages) doc.addPage(page);
    let label = identifier(file.name);
    while (label.length && font.widthOfTextAtSize(label, 11) > 400) label = label.slice(0, -1);
    contents.drawText(label + '   ' + next + '–' + (next + pages.length - 1), {
      x: 40,
      y: 750 - i * 22,
      size: 11,
      font,
    });
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (b) =>
      b.toString(16).padStart(2, '0'),
    ).join('');
    log.push([file.name, next, next + pages.length - 1, hash]);
    next += pages.length;
  }
  for (const [i, page] of doc.getPages().entries()) {
    const { x, y } = page.getCropBox();
    page.drawText(String(i + 1), { x: x + 18, y: y + 15, size: 10, font, color: rgb(0.2, 0.2, 0.2) });
  }
  setOutline(doc, bookmarks);
  return {
    files: [await pdfOut('bundle.pdf', doc), textFile('source-log.csv', csv(log), 'text/csv;charset=utf-8')],
    report:
      doc.getPageCount() +
      ' pages including the contents page. Open the PDF and source log to review the packet.',
  };
}
export async function pdfOperation(rank, files, opts) {
  if (rank === 157) return bundle(files);
  const file = files[0],
    base = fileStem(file.name);
  if (rank === 125 || rank === 143 || rank === 182) return rebuild(file, opts, rank);
  if (rank === 99) return statementCsv(opts.review);
  const bytes = new Uint8Array(await file.arrayBuffer());
  if ([64, 69, 98, 108, 178].includes(rank))
    return withPdf(bytes, async (pdf) => {
      countPages(pdf.numPages, 100);
      if (rank === 64) {
        const { Document, Paragraph, Packer, PageBreak, TextRun } = await import('docx'),
          paragraphs = [];
        let hasText = false;
        for (let n = 1; n <= pdf.numPages; n++) {
          const text = await pageText(pdf, n);
          if (text.trim()) hasText = true;
          if (n > 1) paragraphs.push(new Paragraph({ children: [new PageBreak()] }));
          for (const line of text.split('\n'))
            paragraphs.push(new Paragraph({ children: [new TextRun(line)] }));
        }
        if (!hasText) throw Error('No selectable text found. Run OCR PDF first.');
        const doc = new Document({ sections: [{ children: paragraphs }] });
        return {
          files: [{ name: base + '.docx', blob: await Packer.toBlob(doc) }],
          report:
            'Created an editable text document. Columns, images, and original typography are not preserved.',
        };
      }
      if (rank === 98) {
        countPages(pdf.numPages, 60);
        const { default: PptxGenJS } = await import('pptxgenjs');
        const ppt = new PptxGenJS();
        const first = (await pdf.getPage(1)).getViewport({ scale: 1 }),
          w = 10,
          h = Math.max(1, Math.min(40, (10 * first.height) / first.width));
        ppt.defineLayout({ name: 'PDF', width: w, height: h });
        ppt.layout = 'PDF';
        for (let n = 1; n <= pdf.numPages; n++) {
          const { canvas, viewport } = await raster(pdf, n, 1.5);
          const scale = Math.min(w / viewport.width, h / viewport.height),
            iw = scale * viewport.width,
            ih = scale * viewport.height;
          ppt
            .addSlide()
            .addImage({
              data: canvas.toDataURL('image/jpeg', 0.9),
              x: (w - iw) / 2,
              y: (h - ih) / 2,
              w: iw,
              h: ih,
            });
          canvas.width = 0;
        }
        return {
          files: [{ name: base + '.pptx', blob: await ppt.write({ outputType: 'blob' }) }],
          report: pdf.numPages + ' slide images. Text is part of each image.',
        };
      }
      if (rank === 69 || rank === 108) {
        if (!opts.choices.length) throw Error('Select one or more items to save.');
        const outputs = [];
        if (rank === 108) {
          const records = await pdf.getAttachments();
          for (const key of opts.choices) {
            const record = records?.get(key);
            if (!record) throw Error('Rescan attachments first.');
            const content = record.content ?? (await pdf.getAttachmentContent(key));
            if (!content) throw Error('The selected attachment could not be read.');
            outputs.push(textFile(safeName(record.filename || key), content, 'application/octet-stream'));
          }
        } else {
          const images = await imagesIn(pdf);
          for (const key of opts.choices) {
            const i = Number(key),
              image = images[i];
            if (!image) throw Error('Rescan images first.');
            outputs.push(
              textFile(
                'page-' + image.page + '-image-' + (i + 1) + '.png',
                await embeddedPng(image),
                'image/png',
              ),
            );
          }
        }
        return { files: outputs, report: outputs.length + ' selected files ready.' };
      }
      const doc = await load(bytes),
        n = between(opts.page, 1, pdf.numPages, 'Page');
      if (!Number.isInteger(n)) throw Error('Choose a whole page number.');
      const pg = doc.getPage(n - 1),
        readerPage = await pdf.getPage(n),
        view = readerPage.getViewport({ scale: 1 });
      const [x, y, width, height] = ['x', 'y', 'width', 'height'].map((k) => between(opts[k], 0, 100, k));
      if (width <= 0 || height <= 0 || x + width > 100 || y + height > 100)
        throw Error('Choose a visible annotation rectangle within the page.');
      const points = [
        [x, y],
        [x + width, y],
        [x, y + height],
        [x + width, y + height],
      ].map(([a, b]) => view.convertToPdfPoint((a * view.width) / 100, (b * view.height) / 100));
      const xs = points.map((p) => p[0]),
        ys = points.map((p) => p[1]),
        rect = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
      const params = {
        Type: 'Annot',
        Subtype: opts.kind === 'highlight' ? 'Highlight' : 'Text',
        Rect: rect,
        Contents: PDFHexString.fromText(opts.note || 'Highlight'),
        C: [1, 0.8, 0.1],
        F: 4,
      };
      if (params.Subtype === 'Highlight') params.QuadPoints = points.flat();
      const ann = doc.context.register(doc.context.obj(params));
      pg.node.addAnnot(ann);
      return {
        files: [await pdfOut(base + '-annotated.pdf', doc)],
        report: 'Added one annotation to page ' + n + '.',
      };
    });
  const doc = await load(bytes);
  countPages(doc.getPageCount(), 500);
  if (rank === 73) {
    for (const n of pageList(opts.pages, doc.getPageCount())) {
      const p = doc.getPage(n - 1);
      p.setRotation(degrees((p.getRotation().angle + Number(opts.rotation) + 360) % 360));
    }
  }
  if (rank === 68) {
    let unicode;
    for (const field of opts.fields) {
      const f = doc.getForm().getField(field.name);
      if (f.isReadOnly()) continue;
      // A field that keeps its value also keeps the appearance stored in the PDF.
      if (f instanceof PDFTextField) {
        if ((f.getText() || '').replace(/\r\n?/g, '\n') === field.value.replace(/\r\n?/g, '\n')) continue;
        f.setText(field.value);
      } else if (f instanceof PDFCheckBox) {
        if (f.isChecked() === Boolean(field.value)) continue;
        field.value ? f.check() : f.uncheck();
      } else if (f instanceof PDFDropdown || f instanceof PDFOptionList || f instanceof PDFRadioGroup) {
        if (([f.getSelected()].flat()[0] || '') === field.value) continue;
        if (field.value) f.select(field.value);
        else f.clear();
      } else continue;
      // The standard form font holds Western European letters only. A value in another
      // alphabet is drawn with the bundled Unicode font, embedded in full so that a PDF
      // reader can keep editing the field.
      const shown =
        f instanceof PDFTextField
          ? field.value
          : f instanceof PDFDropdown
            ? f.getSelected().join('')
            : f instanceof PDFOptionList
              ? f.getOptions().join('')
              : '';
      if (shown && beyondWestern(shown)) {
        unicode ??= await fontFor(doc, shown, { subset: false });
        assertShown(unicode, shown);
        f.updateAppearances(unicode);
      } else if (f.needsAppearancesUpdate()) {
        f.defaultUpdateAppearances(doc.getForm().getDefaultFont());
      }
    }
    // Rebuilding every field would also redraw untouched widgets without a
    // cached appearance, including values unsupported by the default font.
  }
  if (rank === 120) {
    const entries = opts.review
      .split(/\r?\n/)
      .filter((s) => s.trim())
      .map((line) => {
        const m = /^(\d+)\s*\|\s*(.+)$/.exec(line);
        if (!m || +m[1] < 1 || +m[1] > doc.getPageCount())
          throw Error('Use one bookmark per line as page | title.');
        return { index: +m[1] - 1, name: m[2].trim() };
      });
    setOutline(doc, entries);
  }
  return {
    files: [await pdfOut(base + '-' + { 73: 'rotated', 68: 'filled', 120: 'bookmarks' }[rank] + '.pdf', doc)],
    report: 'Saved a new PDF copy.',
  };
}
