import test from 'node:test';
import assert from 'node:assert/strict';
import Excel from 'exceljs';
import Papa from 'papaparse';
import { parseTable, typedTable, tableCsv, jsonTable, worksheetTable } from '../src/lib/tables.mjs';

test('CSV keeps IDs and formula-like text as text in a real XLSX workbook', async () => {
  const table = parseTable('id,expression,quantity\n00012345678901234567,=1+1,4', ',', true);
  const workbook = new Excel.Workbook();
  const ws = workbook.addWorksheet('table');
  ws.addRows(typedTable(table, ['text','text','number'], true));
  const reopened = new Excel.Workbook();
  await reopened.xlsx.load(await workbook.xlsx.writeBuffer());
  const row = reopened.worksheets[0].getRow(1);
  assert.deepEqual(row.values.slice(1), ['00012345678901234567','=1+1',4]);
  assert.equal(row.getCell(2).type, Excel.ValueType.String);
});
test('chosen numeric columns require an accurate decimal round-trip', () => {
  const convert = (v, excel) => typedTable({headers:['amount'],rows:[[v]]},['number'],excel)[0][0];
  for (const v of ['1e-999', '-1e-999', '9007199254740991.1', '1.00000000000000001', '9999999999999999']) {
    assert.throws(() => convert(v,false), /Use Text/);
    assert.throws(() => convert(v,true), /Use Text/);
  }
  assert.equal(convert('+.50',true), 0.5);
  assert.equal(convert('0012.000',true),12);
  assert.equal(convert('-.1250',true),-0.125);
  assert.equal(convert('1234567890123456',false),1234567890123456);
  assert.throws(() => convert('1234567890123456',true), /Use Text/);
  assert.throws(() => convert('1e-310',true), /Use Text/);
});
test('JSON numbers keep their source spelling and remain numeric inside nested arrays', () => {
  const json = '[{"long":900719925474099301,"tiny":1e-999,"negative":-0,"typed":"-0","array":[1.2300,{"id":9007199254740991.1,"string":"9007199254740991.1"}]}]';
  const table = jsonTable(json);
  const records = Papa.parse(tableCsv([table.headers,...table.rows],',',true)).data;
  assert.deepEqual(records[1], ['900719925474099301','1e-999','-0',"'-0",'[1.2300,{"id":9007199254740991.1,"string":"9007199254740991.1"}]']);
  const expanded = jsonTable('[{"items":[1.2300,0e-15,-2.0e+03]}]', '/items');
  assert.equal(tableCsv(expanded.rows,',',true),'1.2300\r\n0e-15\r\n-2.0e+03');
});
test('reads falsy and missing cached formula results, preserving a padded display identifier', async () => {
  const workbook = new Excel.Workbook();
  const ws = workbook.addWorksheet('data');
  ws.addRow(['SKU','zero','false','uncached','true','text']);
  ws.addRow([42,{formula:'1-1',result:0},{formula:'1>2',result:false},{formula:'1+1'},{formula:'1<2',result:true},'0012']);
  ws.getCell('A2').numFmt = '000000';
  const reopened = new Excel.Workbook();
  await reopened.xlsx.load(await workbook.xlsx.writeBuffer());
  const table = worksheetTable(reopened.worksheets[0],'iso');
  assert.equal(table.uncached,1);
  assert.deepEqual(table.rows[0],['000042',0,false,'',true,'0012']);
  assert.equal(tableCsv(table.rows,',',true), '000042,0,false,,true,0012');
});
test('a decimal comma is read only when it is selected, with strict thousands groups', () => {
  const convert = (v, decimal) => typedTable({headers:['amount'],rows:[[v]]},['number'],true,decimal)[0][0];
  assert.equal(convert('1,50', ','), 1.5);
  assert.equal(convert('-0,125', ','), -0.125);
  assert.equal(convert('1.234,56', ','), 1234.56);
  assert.equal(convert('12 345,5', ','), 12345.5);
  assert.equal(convert('1.500', ','), 1500);
  assert.equal(convert('007', ','), 7);
  assert.equal(convert('2,5E3', ','), 2500);
  // A point that does not group three digits would silently change the value.
  for (const v of ['1.5', '1,234.56', '12.34,5', ',', '1,2,3']) assert.throws(() => convert(v, ','), /Use Text/);
  assert.throws(() => convert('1,50', '.'), /Use Text/);
  assert.equal(convert('1.50', '.'), 1.5);
  assert.equal(convert('1.50'), 1.5);
});
