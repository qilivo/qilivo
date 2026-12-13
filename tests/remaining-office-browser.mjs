import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PDFDocument, PDFName, StandardFonts, rgb } from 'pdf-lib';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { Document, Packer, Paragraph, TextRun, HeadingLevel, Table, TableCell, TableRow } from 'docx';
import pptxgen from 'pptxgenjs';
import Excel from 'exceljs';
import { remainingOffice } from '../src/data/remaining-office.ts';
import { exampleJpeg } from '../src/lib/exif.mjs';

const routes = Object.fromEntries(remainingOffice.map(([rank, p]) => [rank, p]));
const arg = (name, bytes) => ({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(bytes) });
const oox = (xml, part) => strFromU8(unzipSync(xml)[part]);
async function docx() {
  const table = new Table({
    rows: [
      ['Name', 'Count'],
      ['Tea', '8'],
    ].map(
      (row) => new TableRow({ children: row.map((v) => new TableCell({ children: [new Paragraph(v)] })) }),
    ),
  });
  const doc = new Document({
    creator: 'Private author',
    sections: [
      {
        children: [
          new Paragraph({ text: 'Document heading', heading: HeadingLevel.HEADING_1 }),
          new Paragraph({ children: [new TextRun('Private Person')] }),
          table,
        ],
      },
    ],
  });
  const base = await Packer.toBuffer(doc),
    parts = unzipSync(base);
  const additions =
    '<w:p><w:ins w:id="7" w:author="Alice"><w:r><w:t>Accepted insert</w:t></w:r></w:ins><w:del w:id="8"><w:r><w:delText>Removed line</w:delText></w:r></w:del><w:r><w:rPr><w:vanish/></w:rPr><w:t>Hidden note</w:t></w:r></w:p>';
  parts['word/document.xml'] = strToU8(
    strFromU8(parts['word/document.xml'])
      .replace('</w:tbl>', '<w:tr><w:trPr><w:del w:id="9"/></w:trPr><w:tc><w:p><w:r><w:t>Deleted table entry</w:t></w:r></w:p></w:tc></w:tr></w:tbl>')
      .replace('<w:sectPr', additions + '<w:p><w:pPr><w:pStyle w:val="ListNumber"/></w:pPr><w:r><w:t>First step</w:t></w:r></w:p><w:sectPr'),
  );
  parts['word/comments.xml'] = strToU8(
    '<w:comments xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:comment w:id="0"><w:p><w:r><w:t>Comment note</w:t></w:r></w:p></w:comment></w:comments>',
  );
  const edited = zipSync(parts);
  parts['word/styles.xml'] = strToU8(strFromU8(parts['word/styles.xml']).replace('</w:styles>',
    '<w:style w:type="character" w:styleId="PrivateNote"><w:name w:val="Private note"/><w:rPr><w:vanish/></w:rPr></w:style></w:styles>'));
  parts['word/document.xml'] = strToU8(strFromU8(parts['word/document.xml']).replace('<w:sectPr',
    '<w:p><w:r><w:rPr><w:rStyle w:val="PrivateNote"/></w:rPr><w:t>Internal style note</w:t></w:r></w:p><w:sectPr'));
  return { ordinary: base, edited, hiddenStyle: zipSync(parts) };
}
function epub() {
  return zipSync(
    Object.fromEntries(
      Object.entries({
        mimetype: 'application/epub+zip',
        'META-INF/container.xml':
          '<container><rootfiles><rootfile full-path="OEBPS/book.opf"/></rootfiles></container>',
        'OEBPS/book.opf':
          '<package><manifest><item id="a" href="a.xhtml"/><item id="b" href="b.xhtml"/></manifest><spine><itemref idref="a"/><itemref idref="b"/></spine></package>',
        'OEBPS/a.xhtml': '<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Strict//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-strict.dtd"><html><head><title>One</title></head><body><p>First chapter&nbsp;&copy;<br/>reader</p></body></html>',
        'OEBPS/b.xhtml': '<html><head><title>Two</title></head><body><p>Second chapter<br>line two<img src="https://example.invalid/image.png"><script>unwanted</script></body></html>',
      }).map(([k, v]) => [k, strToU8(v)]),
    ),
  );
}
export async function testRemainingOffice({ page, origin, check }) {
  const word = await docx(),
    wordFile = arg('original.docx', word.edited),
    plainWord = arg('source.docx', word.ordinary);
  const scan = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 850;
    c.height = 225;
    const ctx = c.getContext('2d');
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = 'black';
    ctx.font = 'bold 56px Arial';
    for (const [i, a, b] of [
      [0, 'NAME', 'TOTAL'],
      [1, 'TEA', '250'],
      [2, 'MILK', '500'],
    ]) {
      ctx.fillText(a, 38, 65 + i * 70);
      ctx.fillText(b, 460, 65 + i * 70);
    }
    return c.toDataURL('image/png').split(',')[1];
  });
  const png = arg('table.png', Buffer.from(scan, 'base64')),
    sample = await PDFDocument.create(),
    font = await sample.embedFont(StandardFonts.Helvetica);
  sample.setTitle('Private report');
  sample.setAuthor('Private author');
  const p = sample.addPage([460, 320]);
  for (const [i, s] of [
    'Confidential report',
    '2025-01-01 Tea 10.00 100.00',
    '2025-01-02 Milk -3.00 97.00',
  ].entries())
    p.drawText(s, { x: 20, y: 278 - i * 25, size: 13, font });
  const ins = await sample.embedPng(png.buffer);
  p.drawImage(ins, { x: 40, y: 70, width: 180, height: 50 });
  sample.addPage([300, 240]).drawText('Second page', { x: 10, y: 170, size: 25, font });
  const form = sample.getForm();
  const f = form.createTextField('Customer');
  f.addToPage(p, { x: 20, y: 25, width: 125, height: 20 });
  const notes = form.createTextField('Notes');
  notes.enableMultiline();
  notes.setText('First line\nSecond line');
  notes.addToPage(p, { x: 225, y: 15, width: 180, height: 40 });
  const checkBox = form.createCheckBox('Approved');
  checkBox.addToPage(p, { x: 160, y: 25, width: 22, height: 22 });
  await sample.attach(strToU8('Private attachment value'), 'evidence.txt');
  const pdf = arg('report.pdf', await sample.save());
  const wb = new Excel.Workbook(),
    ws = wb.addWorksheet('Sample');
  ws.addRow(['Sample', 'Amount']);
  ws.addRow(['Local report', 1234]);
  ws.pageSetup.printArea = 'A1:B2';
  const xlsx = arg('sample.xlsx', await wb.xlsx.writeBuffer()),
    pres = new pptxgen();
  const slide = pres.addSlide();
  slide.addText('Local slide title', { x: 1, y: 1, w: 5, h: 1 });
  slide.addNotes('Presenter note for the local test');
  const pptx = arg('sample.pptx', await pres.write({ outputType: 'nodebuffer' }));
  const goto = (rank) => page.goto(origin + routes[rank]);
  const field = (k) => page.locator('[data-office="' + k + '"]'),
    status = page.locator('[data-office-status]'),
    run = page.locator('[data-office-run]');
  async function input(rank, file) {
    await goto(rank);
    await field('file').setInputFiles(file);
  }
  async function action() {
    await run.click();
    await page.waitForFunction(
      () => {
        const e = document.querySelector('[data-office-status]');
        return (
          e?.textContent === 'Ready.' ||
          (!document.querySelector('[data-office-run]').disabled &&
            e.textContent &&
            !['Processing…', ''].includes(e.textContent))
        );
      },
      {},
      { timeout: 145000 },
    );
    assert.equal(await status.innerText(), 'Ready.');
  }
  async function download(index = 0) {
    const a = page.locator('[data-office-downloads] a').nth(index);
    const [d] = await Promise.all([page.waitForEvent('download'), a.click()]);
    return readFile(await d.path());
  }
  async function pdfResult() {
    return PDFDocument.load(await download(), { updateMetadata: false });
  }
  const content = () => page.locator('[data-office-report]').innerText();
  await check('61 Markdown: sanitized HTML preview and exported document', async () => {
    await goto(61);
    await field('source').fill('# Example\n\n**Bold** <script>oops()</script>');
    await action();
    assert.equal(await page.locator('[data-office-doc] strong').innerText(), 'Bold');
    const html = (await download()).toString();
    assert.match(html, /<h1>Example/);
    assert.doesNotMatch(html, /<script/);
  });
  await check('62 DOCX: accept tracked edits and remove comments in package', async () => {
    await input(62, wordFile);
    await action();
    const out = await download(),
      s = oox(out, 'word/document.xml');
    assert.match(s, /Accepted insert/);
    assert.doesNotMatch(s, /<w:ins |Removed line|Deleted table entry/);
    assert.ok(!unzipSync(out)['word/comments.xml']);
  });
  await check('64 PDF to Word: editable text in DOCX body', async () => {
    await input(64, pdf);
    await action();
    const body = oox(await download(), 'word/document.xml');
    assert.match(body, /Confidential report/);
    assert.match(body, /Second page/);
  });
  await check('68 AcroForm values persist on reopening PDF', async () => {
    await input(68, pdf);
    await page.locator('[data-acro="Customer"]').fill('Łódź Київ');
    assert.equal(await page.locator('[data-acro="Notes"]').inputValue(), 'First line\nSecond line');
    await page.locator('[data-acro="Approved"]').check();
    await action();
    const obj = (await pdfResult()).getForm();
    assert.equal(obj.getTextField('Customer').getText(), 'Łódź Київ');
    assert.equal(obj.getTextField('Notes').getText(), 'First line\nSecond line');
    assert.equal(obj.getCheckBox('Approved').isChecked(), true);
  });
  await check('69 Extract embedded PDF image: PNG dimensions', async () => {
    await input(69, pdf);
    await page.locator('[data-item]').first().waitFor();
    await action();
    const b = await download();
    assert.equal(b.subarray(1, 4).toString(), 'PNG');
    assert.equal(b.readUInt32BE(16), 850);
  });
  await check('73 Rotate only designated page', async () => {
    await input(73, pdf);
    await field('pages').fill('2');
    await action();
    const out = await pdfResult();
    assert.deepEqual(
      out.getPages().map((p) => p.getRotation().angle),
      [0, 90],
    );
  });
  await check('80 EPUB reader: chapter navigation and local bookmark', async () => {
    const book = arg('book.epub', epub());
    await input(80, book);
    await field('remember').check();
    await action();
    assert.match(await page.locator('[data-office-doc]').innerText(), /First chapter\s+©/);
    assert.equal(await page.locator('[data-office-doc] br').count(), 1);
    await field('chapter').selectOption('1');
    assert.match(await page.locator('[data-office-doc]').innerText(), /Second chapter/);
    assert.equal(await page.locator('[data-office-doc] img, [data-office-doc] script').count(), 0);
    assert.doesNotMatch(await page.locator('[data-office-doc]').innerText(), /unwanted/);
    await page.reload();
    await field('file').setInputFiles(book);
    await field('remember').check();
    await action();
    assert.equal(await field('chapter').inputValue(), '1');
    await field('remember').uncheck();
  });
  await check('98 PDF to PowerPoint: embedded slide images', async () => {
    await input(98, pdf);
    await action();
    const parts = unzipSync(await download());
    assert.ok(parts['ppt/slides/slide2.xml']);
    assert.ok(Object.keys(parts).filter((x) => /^ppt\/media\/.*\.(jpeg|jpg)$/i.test(x)).length >= 2);
  });
  await check('99 Review statement and reconcile signed running balance', async () => {
    await input(99, pdf);
    await page.waitForFunction(() => document.querySelector('[data-office="review"]').value.includes('Milk'));
    await action();
    const s = (await download()).toString();
    assert.match(s, /Milk/);
    assert.match(s, /97.00,OK/);
  });
  await check('103 Remove and reopen DOCX metadata', async () => {
    await input(103, wordFile);
    await action();
    assert.doesNotMatch(oox(await download(), 'docProps/core.xml'), /Private author/);
  });
  await check('108 Extract original bytes of selected PDF attachment', async () => {
    await input(108, pdf);
    await page.locator('[data-item]').first().waitFor();
    await action();
    assert.equal((await download()).toString(), 'Private attachment value');
  });
  await check('117 Extract visible Word body in order', async () => {
    await input(117, wordFile);
    await action();
    const text = (await download()).toString();
    assert.match(text, /Document heading[\s\S]*Private Person[\s\S]*Tea\t8/);
    assert.doesNotMatch(text, /Hidden note|Removed line|Deleted table entry/);
  });
  await check('118 DOCX heading and table syntax in Markdown', async () => {
    await input(118, wordFile);
    await action();
    const text = (await download()).toString();
    assert.match(text, /# Document heading/);
    assert.match(text, /\| Name \| Count \|\n\| --- \| --- \|\n\| Tea \| 8 \|/);
    assert.match(text, /1\. First step/);
    assert.doesNotMatch(text, /Deleted table entry/);
  });
  await check('119 OCR table: recognize print then export reviewed CSV', async () => {
    await input(119, png);
    await page.locator('[data-office-scan]').click();
    await page.waitForFunction(
      () => document.querySelector('[data-office="review"]').value.length > 0,
      {},
      { timeout: 65000 },
    );
    assert.match(await field('review').inputValue(), /TOTAL/i);
    await field('review').fill('Product\tPrice\nTea\t250');
    await action();
    assert.match((await download()).toString(), /Tea,250/);
  });
  await check('120 Edit PDF bookmarks with valid page destinations', async () => {
    await input(120, pdf);
    await page.getByText('Document ready for review.').waitFor();
    await field('review').fill('2 | Review page');
    await action();
    const out = await pdfResult(),
      tree = out.catalog.lookup(PDFName.of('Outlines'));
    const first = tree.lookup(PDFName.of('First'));
    assert.equal(first.lookup(PDFName.of('Title')).decodeText(), 'Review page');
    assert.equal(String(first.lookup(PDFName.of('Dest')).get(0)), String(out.getPage(1).ref));
  });
  await check('125 Compression chooses a valid file no larger than original', async () => {
    await input(125, pdf);
    await action();
    const bytes = await download();
    assert.ok(bytes.length <= pdf.buffer.length);
    assert.equal((await PDFDocument.load(bytes)).getPageCount(), 2);
  });
  await check('140 Batch OCR: separate results in ZIP', async () => {
    await input(140, [png, arg('second.png', png.buffer)]);
    await action();
    const entries = Object.values(unzipSync(await download()));
    assert.equal(entries.length, 2);
    assert.ok(entries.every((x) => /TOTAL/i.test(strFromU8(x))));
  });
  await check('143 PDF redaction covers the final partially selected pixel without spilling across the next column', async () => {
    const doc = await PDFDocument.create();
    doc.addPage([1000, 400]);
    await input(143, arg('edges.pdf', await doc.save()));
    await page.locator('[data-office-preview]').click();
    const canvas = page.locator('[data-office-canvas]');
    await canvas.waitFor();
    await canvas.scrollIntoViewIfNeeded();
    const r = await canvas.boundingBox();
    await page.mouse.move(r.x + r.width * 0.30121, r.y + r.height * 0.2);
    await page.mouse.down();
    await page.mouse.move(r.x + r.width * 0.68502, r.y + r.height * 0.8);
    await page.mouse.up();
    await action();
    const out = await pdfResult();
    const resources = out.getPage(0).node.Resources().lookup(PDFName.of('XObject'));
    const jpeg = resources.lookup(resources.keys()[0]).getContents();
    const [masked, outside] = await page.evaluate(async (data) => {
      const image = new Image();
      image.src = 'data:image/jpeg;base64,' + data;
      await image.decode();
      const c = document.createElement('canvas');
      c.width = image.width;
      c.height = image.height;
      const ctx = c.getContext('2d');
      ctx.drawImage(image, 0, 0);
      return [1370, 1371].map((x) => ctx.getImageData(x, 400, 1, 1).data[0]);
    }, Buffer.from(jpeg).toString('base64'));
    assert.ok(masked < 12 && outside > 243, 'Boundary colors: ' + [masked, outside]);
  });
  await check('143 Redacted PDF has black pixels in the chosen area and no attachments', async () => {
    await input(143, pdf);
    await field('pages').fill('1');
    await action();
    const out = await pdfResult();
    assert.equal(out.getPageCount(), 2);
    const resources = out.getPage(0).node.Resources().lookup(PDFName.of('XObject'));
    const jpeg = resources.lookup(resources.keys()[0]).getContents();
    const darkest = await page.evaluate(async (data) => {
      const image = new Image();
      image.src = 'data:image/jpeg;base64,' + data;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image, 0, 0);
      return Math.max(
        ...ctx
          .getImageData(Math.floor(image.width * 0.25), Math.floor(image.height * 0.16), 1, 1)
          .data.slice(0, 3),
      );
    }, Buffer.from(jpeg).toString('base64'));
    assert.ok(darkest < 12);
    assert.ok(!out.catalog.get(PDFName.of('Names')));
  });
  for (const [rank, file] of [
    [147, xlsx],
    [148, plainWord],
    [151, pptx],
  ])
    await check(rank + ' Office engine renders actual ' + file.name + ' to PDF', async () => {
      await input(rank, file);
      if (rank === 151) await field('notes').check();
      await action();
      const out = await pdfResult();
      assert.ok(out.getPageCount() >= (rank === 151 ? 2 : 1));
      assert.match(out.getProducer() || '', /LibreOffice/i);
    });
  await check('156 Document release inspection: DOCX, JPEG and PDF', async () => {
    await input(156, [wordFile, pdf, arg('photo.jpg', exampleJpeg())]);
    await action();
    const text = (await download()).toString();
    for (const token of ['Tracked edits', 'Embedded files', 'EXIF block count', 'Private author'])
      assert.ok(text.includes(token));
  });
  await check('157 PDF bundle contents, bookmarks and source checksums', async () => {
    await input(157, [pdf, arg('next.pdf', pdf.buffer)]);
    await action();
    const out = await pdfResult();
    assert.equal(out.getPageCount(), 5);
    assert.ok(out.catalog.get(PDFName.of('Outlines')));
    const log = (await download(1)).toString();
    assert.match(log, /next.pdf,4,5,[a-f0-9]{64}/);
  });
  await check('166 Metadata report describes each input', async () => {
    await input(166, [pdf, arg('photo.jpg', exampleJpeg())]);
    await action();
    const text = (await download()).toString();
    assert.match(text, /report.pdf,Author,Private author/);
    assert.match(text, /photo.jpg,EXIF block count,1/);
  });
  await check('177 Inspect hidden Word text and comment', async () => {
    await input(177, wordFile);
    await action();
    const s = await content();
    assert.match(s, /Hidden note/);
    assert.match(s, /Comment note/);
  });
  await check('178 PDF note stored as a page annotation', async () => {
    await input(178, pdf);
    await field('kind').selectOption('note');
    await field('note').fill('Review requested');
    await action();
    const out = await pdfResult();
    const a = out
      .getPage(0)
      .node.Annots()
      .asArray()
      .map((ref) => out.context.lookup(ref));
    assert.ok(a.some((x) => x.get(PDFName.of('Contents'))?.decodeText() === 'Review requested'));
  });
  await check('182 Journalist release copies remove named passages and hidden Word data', async () => {
    await input(182, {...wordFile, name:'Private Person.docx'});
    await field('terms').fill('Private Person');
    await action();
    const exported = page.locator('[data-office-downloads] a').first();
    assert.equal(await exported.getAttribute('download'), 'release-copy.txt');
    const text = (await download()).toString();
    assert.match(text, /\[redacted\]/);
    assert.doesNotMatch(text, /Private Person|Hidden note|Comment note/);
    await input(182, {...pdf, name:'Private Person.pdf'});
    await field('pages').fill('1');
    await action();
    assert.equal(await exported.getAttribute('download'), 'release-copy.pdf');
    assert.equal((await pdfResult()).getPageCount(), 2);
  });
  await check('Word style-based hidden text is reported and protected during text export', async () => {
    const styled = arg('style-hidden.docx', word.hiddenStyle);
    await input(156, styled);
    await action();
    assert.match((await download()).toString(), /"Style rules that can hide text": "Present"/);
    await input(177, styled);
    await action();
    assert.match(await content(), /"hiddenTextStyles": "Present"/);
    for (const rank of [117, 118, 182]) {
      await input(rank, styled);
      await run.click();
      await page.getByText(/This document defines styles that can hide text/).waitFor();
      assert.equal(await page.locator('[data-office-downloads] a').count(), 0);
    }
  });
}
