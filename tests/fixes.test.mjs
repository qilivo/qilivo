import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import Papa from 'papaparse';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { formulaRisk, plainAmount } from '../src/lib/csv-safety.mjs';
import { reviewedTable } from '../src/lib/remaining-office-flows.mjs';
import { privacyOperation } from '../src/lib/remaining-data-privacy.mjs';
import { numericEntities } from '../src/lib/xhtml-entities.mjs';
import { editableBlocks, replaceBlock } from '../src/lib/pdf-edit.mjs';

test('exported tables keep signed amounts as numbers and still neutralise formulas', async () => {
  for (const value of ['-42.10', '+1,250.00', '-5 %', '-€12,30', '-$42.10', '-1 234,56', '-', '12.50', 'Coffee', '2026-01-05'])
    assert.equal(formulaRisk.test(value), false, value);
  for (const value of ['=SUM(A1:A9)', '+A1', '-A1', '-$A$1', '@SUM(1)', '-2+3+cmd|\' /C calc\'!A0', ' =1+1', '\t=1+1', '--5', '-5\n=A1'])
    assert.equal(formulaRisk.test(value), true, value);
  assert.equal(plainAmount('-42.10'), true);
  assert.equal(Papa.unparse([['Coffee', '-42.10'], ['=HYPERLINK("x")', '+10']], { escapeFormulae: formulaRisk }),
    'Coffee,-42.10\r\n"\'=HYPERLINK(""x"")",+10');
  const saved = await reviewedTable('Item\tAmount\nBolt\t-5\n=1+1\t7').files[0].blob.text();
  assert.equal(saved, 'Item,Amount\r\nBolt,-5\r\n"\'=1+1",7');
});

test('a cleaned email keeps CR LF line ends in its body', async () => {
  const source = 'From: a@example.org\nX-Mailer: Sample\nSubject: Hello\n\nFirst line\nSecond line\n';
  const result = privacyOperation(167, { input: source, columns: 'X-Mailer' });
  const text = result.files[0].text;
  assert.equal(text, 'From: a@example.org\r\nSubject: Hello\r\n\r\nFirst line\r\nSecond line\r\n');
  assert.equal(privacyOperation(167, { input: text, columns: 'X-Mailer' }).files[0].text, text);
});

test('named XHTML entities become numeric references and XML entities stay', () => {
  assert.equal(numericEntities('a&nbsp;b &mdash; &copy; &amp; &lt; &apos; &unknown;'), 'a&#xa0;b &#x2014; &#xa9; &amp; &lt; &apos; &unknown;');
});

const liberation = readFileSync(new URL('../node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf', import.meta.url));
async function reopen(doc) {
  return PDFDocument.load(await doc.save({ updateFieldAppearances: false }), { updateMetadata: false });
}

test('PDF text in a standard font keeps its state across text objects and can be replaced', async () => {
  const doc = await PDFDocument.create(), page = doc.addPage([300, 200]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText('Hello world', { x: 20, y: 150, size: 12, font });
  const source = await reopen(doc), key = Object.keys(Object.fromEntries(source.getPage(0).node.normalizedEntries().Font.entries()))[0];
  // The font is selected in one text object and used in the next, as many producers write it.
  const stream = source.context.flateStream('BT ' + key + ' 12 Tf ET q BT 20 100 Td (Second line 2025) Tj ET Q BT 20 80 Td (Third line) Tj ET');
  source.getPage(0).node.set(source.context.obj('Contents').constructor.of('Contents'), source.context.register(stream));
  const blocks = editableBlocks(source);
  assert.deepEqual(blocks.map(block => block.text), ['Second line 2025', 'Third line']);
  await replaceBlock(source, blocks[0], 'Second line 2026');
  const edited = await reopen(source);
  assert.deepEqual(editableBlocks(edited).map(block => block.text), ['Second line 2026', 'Third line']);
  await assert.rejects(replaceBlock(edited, editableBlocks(edited)[1], 'A much longer replacement that cannot fit'), /wider than the original/);
});

test('the editor leaves out invisible text, which other callers can still read', async () => {
  const doc = await PDFDocument.create(), page = doc.addPage([300, 200]);
  page.drawText('Visible line', { x: 20, y: 150, size: 12, font: await doc.embedFont(StandardFonts.Helvetica) });
  const source = await reopen(doc), key = Object.keys(Object.fromEntries(source.getPage(0).node.normalizedEntries().Font.entries()))[0];
  const stream = source.context.flateStream('BT ' + key + ' 12 Tf 20 150 Td (Visible line) Tj 3 Tr 0 -30 Td (Recognized layer) Tj 0 Tr 0 -30 Td (Last line) Tj ET');
  source.getPage(0).node.set(source.context.obj('Contents').constructor.of('Contents'), source.context.register(stream));
  assert.deepEqual(editableBlocks(source).map(block => block.text), ['Visible line', 'Recognized layer', 'Last line']);
  assert.deepEqual(editableBlocks(source, { visibleOnly: true }).map(block => block.text), ['Visible line', 'Last line']);
});

test('PDF text in an embedded subset font is replaced with the glyphs that the font holds', async () => {
  const doc = await PDFDocument.create(), page = doc.addPage([400, 200]);
  doc.registerFontkit(fontkit);
  const font = await doc.embedFont(liberation, { subset: true });
  page.drawText('Рахунок 2025 для Оксани', { x: 20, y: 150, size: 12, font });
  page.drawText('Total 1,250.00', { x: 20, y: 120, size: 12, font });
  const source = await reopen(doc), blocks = editableBlocks(source);
  assert.deepEqual(blocks.map(block => block.text), ['Рахунок 2025 для Оксани', 'Total 1,250.00']);
  await assert.rejects(replaceBlock(source, blocks[0], 'Рахунок 2026 для Оксани'), /no glyph for: 6/);
  await replaceBlock(source, blocks[0], 'Рахунок 2052 для Оксани');
  await replaceBlock(source, editableBlocks(source)[1], 'Total 2,150.00');
  const edited = await reopen(source);
  assert.deepEqual(editableBlocks(edited).map(block => block.text), ['Рахунок 2052 для Оксани', 'Total 2,150.00']);
});
