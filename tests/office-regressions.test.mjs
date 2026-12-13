import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { PDFDocument, PDFName, StandardFonts, decodePDFRawStream } from 'pdf-lib';
import { zipSync, strToU8 } from 'fflate';
import { editableBlocks, replaceBlock } from '../src/lib/pdf-edit.mjs';
import { fontFor } from '../src/lib/pdf-fonts.mjs';
import { archive } from '../src/lib/remaining-office-docs.mjs';

async function rawText(content) {
  const doc = await PDFDocument.create();
  const page = doc.addPage();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.node.setFontDictionary(PDFName.of('F'), font.ref);
  const stream = doc.context.flateStream('BT /F 12 Tf 20 100 Td ' + content + ' ET');
  page.node.set(PDFName.of('Contents'), doc.context.register(stream));
  return PDFDocument.load(await doc.save());
}

function source(doc) {
  return new TextDecoder().decode(decodePDFRawStream(doc.getPage(0).node.Contents()).decode());
}

test('editing a TJ line preserves the first glyph offset, trailing space and the following instruction', async () => {
  const doc = await rawText('[-700 (ab) 12 (cd) -1500] TJ (next) Tj');
  const [line] = editableBlocks(doc);
  assert.equal(line.text, 'abcd');
  await replaceBlock(doc, line, 'ab');
  const edited = await PDFDocument.load(await doc.save());
  assert.match(source(edited), /\[-700\] TJ \[<6162> -1044\] TJ \[-1500\] TJ\s+\(next\) Tj/);
  assert.deepEqual(editableBlocks(edited).map(b => b.text), ['ab','next']);
  await assert.rejects(replaceBlock(edited, editableBlocks(edited)[0], 'much longer'), /wider/);
});

test('an untouched line retains kerning, and text used for clipping is not editable', async () => {
  const doc = await rawText('[(AV) 60 (ATAR)] TJ 4 Tr (clipping path) Tj 0 Tr (caption) Tj');
  const blocks = editableBlocks(doc, {visibleOnly:true});
  assert.deepEqual(blocks.map(b => b.text), ['AVATAR','caption']);
  const before = source(doc);
  await replaceBlock(doc, blocks[0], blocks[0].text);
  assert.equal(source(doc), before);
});

test('editing a shared stream only changes the selected page', async () => {
  const doc = await rawText('(original) Tj');
  const first = doc.getPage(0), second = doc.addPage();
  second.node.set(PDFName.of('Resources'), first.node.Resources());
  const shared = doc.context.obj([first.node.get(PDFName.of('Contents'))]);
  for (const page of [first,second]) page.node.set(PDFName.of('Contents'), shared);
  await replaceBlock(doc, editableBlocks(doc)[1], 'copy');
  const result = await PDFDocument.load(await doc.save());
  assert.deepEqual(editableBlocks(result).map(b => b.text), ['original','copy']);
});

test('Unicode PDF output uses the bundled font and rejects missing characters', async t => {
  const font = await readFile(new URL('../node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf', import.meta.url));
  const fetchFont = t.mock.method(globalThis,'fetch',async path => {
    assert.equal(path, '/pdf-assets/standard_fonts/LiberationSans-Regular.ttf');
    return new Response(font);
  });
  const doc = await PDFDocument.create();
  const text = 'Łódź Київ Αθήνα';
  const local = await fontFor(doc, text);
  doc.addPage().drawText(text, {font:local});
  const result = await PDFDocument.load(await doc.save());
  assert.equal(editableBlocks(result)[0].text, text);
  await assert.rejects(fontFor(doc, '日本'), /cannot show/);
  assert.equal(fetchFont.mock.callCount(), 1);
});

test('package paths are unambiguous before DOCX or EPUB parsing', async () => {
  const blob = new Blob([zipSync({'word/../document.xml':strToU8('invalid')})]);
  await assert.rejects(archive(blob), /unsupported file path/);
});
