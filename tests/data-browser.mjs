import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import Excel from 'exceljs';
import { zipSync, strToU8 } from 'fflate';

function docx(text, cell) {
  const body = '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>' + text + '</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>' + cell + '</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>';
  return Buffer.from(zipSync({'word/document.xml':strToU8(body)}));
}
export async function testDataTools({page,origin,check}) {
  const visit = path => page.goto(origin+'/en/'+path+'/');
  async function download(selector) {
    const [d] = await Promise.all([page.waitForEvent('download'),page.locator(selector).click()]);
    return readFile(await d.path());
  }
  await check('17 Barcode Generator: valid EAN13 and invalid check digit',async () => {
    await visit('qr-barcode/barcode');
    await page.locator('[data-format]').selectOption('EAN13');
    await page.locator('[data-content]').fill('4006381333931');
    await page.locator('[data-create]').click();
    const xml = (await download('[data-save]')).toString();
    assert.match(xml,/<svg/);assert.match(xml,/<rect/);assert.match(xml,/400638/);
    await page.locator('[data-content]').fill('4006381333932');
    await page.locator('[data-create]').click();
    await page.getByText(/Check the characters/).waitFor();assert.equal(await page.locator('[data-save]').isVisible(),false);
  });
  await check('18 Excel to CSV: sheet selection, dates, UTF-16 and delimiter',async () => {
    const wb = new Excel.Workbook();
    wb.addWorksheet('Other').addRow(['elsewhere']);
    const ws = wb.addWorksheet('Items');
    ws.addRow(['SKU','Date','Count','Zero','False','Missing']);
    ws.addRow([1,new Date('2025-01-29T00:00:00Z'),4,{formula:'1-1',result:0},{formula:'1>2',result:false},{formula:'1+1'}]);
    ws.getCell('A2').numFmt = '000';
    await visit('spreadsheets/xlsx-to-csv');
    await page.locator('[data-book]').setInputFiles({name:'book.xlsx',mimeType:'application/octet-stream',buffer:Buffer.from(await wb.xlsx.writeBuffer())});
    await page.locator('[data-sheet] option[value="1"]').waitFor({state:'attached'});
    await page.locator('[data-sheet]').selectOption('1');
    await page.locator('[data-delimiter]').selectOption(';');await page.locator('[data-date]').selectOption('day');await page.locator('[data-encoding]').selectOption('utf16');
    assert.match(await page.locator('[data-formula-note]').innerText(), /1 formula has no saved result/);
    await page.locator('[data-export]').click();
    const bytes = await download('[data-download]');
    assert.equal(bytes.readUInt16LE(),0xfeff);
    assert.equal(bytes.toString('utf16le',2),'SKU;Date;Count;Zero;False;Missing\r\n001;2025-01-29;4;0;false;');
  });
  await check('19 CSV to Excel: repeated import and exact cell types',async () => {
    await visit('spreadsheets/csv-to-xlsx');
    await page.locator('[data-source]').fill('Code,Quantity,Note\n001,54,"red, blue"');await page.locator('[data-preview]').click();
    await page.locator('select[data-column="1"]').selectOption('number');await page.locator('[data-export]').click();
    const wb = new Excel.Workbook();await wb.xlsx.load(await download('[data-download]'));
    assert.deepEqual(wb.worksheets[0].getRow(2).values.slice(1),['001',54,'red, blue']);
    await page.locator('[data-source]').fill('Value\n9007199254740991.1');
    await page.locator('[data-preview]').click();await page.locator('select[data-column="0"]').selectOption('number');
    await page.locator('[data-export]').click();await page.getByText(/Use Text to keep the original value/).waitFor();
    assert.equal(await page.locator('[data-download]').isVisible(),false);
  });
  await check('29 CSV to JSON: headers, booleans and quoted line breaks',async () => {
    await visit('structured-data/csv-to-json');
    await page.locator('[data-source]').fill('id,enabled,comment\n0007,true,"a\nb"');await page.locator('[data-preview]').click();
    await page.locator('select[data-column="1"]').selectOption('boolean');await page.locator('[data-export]').click();
    assert.deepEqual(JSON.parse((await download('[data-download]')).toString()),[{id:'0007',enabled:true,comment:'a\nb'}]);
  });
  await check('30 JSON to CSV: array expansion and selected nested fields',async () => {
    await visit('structured-data/json-to-csv');await page.locator('[data-example]').click();
    await page.locator('[data-expand]').selectOption('/tags');
    await page.locator('input[data-column="1"]').uncheck();await page.locator('[data-export]').click();
    assert.match((await download('[data-download]')).toString(),/\/id,\/tags\r\n001,hot\r\n001,green\r\n002,hot/);
    await page.locator('[data-source]').fill('[{"n":1e-999,"items":[9007199254740991.1,-0]}]');
    await page.locator('[data-preview]').click();await page.locator('[data-export]').click();
    assert.match((await download('[data-download]')).toString(),/1e-999,"\[9007199254740991\.1,-0\]"/);
  });
  await check('58 CSS Gradient Generator: variable stops and usable CSS output',async () => {
    await visit('design/gradient');await page.locator('[data-angle]').fill('135');
    await page.locator('[data-add]').click();await page.locator('.stop-row input[type=number]').last().fill('32');
    assert.match(await page.locator('[data-css]').inputValue(),/^background: linear-gradient\(135deg, #[\da-f]{6} 0%, #[\da-f]{6} 32%, #[\da-f]{6} 100%\);$/);
    assert.match(await page.locator('[data-art]').evaluate(el=>getComputedStyle(el).backgroundImage),/linear-gradient/);
    await page.locator('[data-angle]').fill('370');assert.equal(await page.locator('[data-css]').inputValue(),'');
    await page.locator('[data-angle]').fill('90');assert.ok(await page.locator('[data-copy]').isEnabled());
  });
  await check('60 Compare Word documents: paragraph and table differences',async () => {
    await visit('documents/compare');
    for (const [field,file,txt,cell] of [['first','old.docx','Old title','Before'],['second','new.docx','New title','After']]) {
      await page.locator('[data-'+field+']').setInputFiles({name:file,mimeType:'application/octet-stream',buffer:docx(txt,cell)});
    }
    await page.locator('[data-run]').click();await page.getByText('4 added or removed paragraphs and rows.').waitFor();
    const changes = await page.locator('[data-changes]').innerText();
    for (const expected of ['Removed Old title','Added New title','Table row: ["After"]','Table row: ["Before"]']) assert.ok(changes.includes(expected),changes);
  });
}
