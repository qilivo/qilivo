import Papa from 'papaparse';
import { compareNumber, isLosslessNumber, parse as parseJson, splitNumber, stringify as stringifyJson } from 'lossless-json';
import { formulaText } from './csv-safety.mjs';

export const maxRows = 20000;
const maxCols = 256;
export function checkSize(rows, cols) {
  if (rows > maxRows || cols > maxCols || rows * cols > 300000)
    throw new Error('Use a table with at most 20,000 rows, 256 columns, and 300,000 cells.');
}
export function parseTable(text, delimiter, hasHeaders) {
  const value = text.replace(/^\uFEFF/, '');
  if (!value.trim()) throw new Error('Enter a table first.');
  if (value.length > 5_000_000) throw new Error('Use up to 5 million characters.');
  const { data, errors } = Papa.parse(value, { delimiter, skipEmptyLines: true, preview: maxRows + 2 });
  if (errors.length) throw new Error('CSV: ' + errors[0].message);
  if (!data.length) throw new Error('No data rows found.');
  const width = data[0].length;
  checkSize(data.length, width);
  const headers = hasHeaders ? data.shift() : Array.from({length:width}, (_, i) => 'Column ' + (i + 1));
  if (headers.some(h => !h.trim()) || new Set(headers).size !== headers.length)
    throw new Error('Use a unique, nonempty name for every column, or turn off the header row.');
  const uneven = data.findIndex(row => row.length !== width);
  if (uneven >= 0) throw new Error('Row ' + (uneven + (hasHeaders ? 2 : 1)) + ' has a different number of columns.');
  return { headers, rows: data };
}
// Returns the number in the notation JSON uses, or nothing when the text is not a number.
// With a decimal comma, points or spaces may group the whole part in threes: 1.234,56.
function numberLiteral(text, decimal) {
  const value = text.trim();
  if (decimal !== ',') return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[Ee][+-]?\d+)?$/.test(value) ? value : undefined;
  // Reject inconsistent grouping instead of silently deleting a stray point.
  const match = /^([+-]?)(\d{1,3}(?:\.\d{3})+|\d{1,3}(?:[\u00A0\u202F ]\d{3})+|\d*)(?:,(\d*))?((?:[Ee][+-]?\d+)?)$/.exec(value);
  if (!match || (!match[2] && !match[3])) return;
  return match[1] + (match[2].replace(/[.\u00A0\u202F ]/g, '') || '0') + (match[3] ? '.' + match[3] : '') + match[4];
}
export function typedTable(table, types, excel = false, decimal = '.') {
  return table.rows.map((row, i) => row.map((v, j) => {
    const type = types[j] || 'text';
    if (type === 'text' || v === '') return v;
    const number = type === 'number' ? numberLiteral(v, decimal) : undefined;
    if (number !== undefined) {
      const literal = number.replace(/^\+/, '').replace(/^(-?)\./, (_, sign) => sign + '0.');
      const value = Number(literal);
      const exact = Number.isFinite(value) && (!Number.isInteger(value) || Number.isSafeInteger(value)) &&
        compareNumber(literal, String(value)) === 0;
      if (exact && (!excel || (splitNumber(literal).digits.length <= 15 && (value === 0 || Math.abs(value) >= 2.2250738585072014e-308)))) return value;
    }
    if (type === 'boolean' && /^(true|false)$/i.test(v.trim())) return v.trim().toLowerCase() === 'true';
    throw new Error('Row ' + (i + 1) + ', column "' + table.headers[j] + '" cannot be converted to ' + type + '. Use Text to keep the original value.');
  }));
}
export function tableCsv(rows, delimiter, safe, pattern = formulaText) {
  // CSV has no type information. Apply spreadsheet protection to source text
  // before converting exact JSON numbers to their original decimal spelling.
  const data = rows.map(row => row.map(cell => {
    if (isLosslessNumber(cell)) return cell.toString();
    if (safe && typeof cell === 'string' && pattern.test(cell)) return "'" + cell;
    return cell;
  }));
  return Papa.unparse(data, { delimiter, newline: '\r\n' });
}
export function encodeCsv(text, encoding) {
  if (encoding === 'utf16') {
    const bytes = new Uint8Array(2 + text.length * 2);
    bytes.set([255, 254]);
    for (let i = 0; i < text.length; i++) {
      const unit = text.charCodeAt(i);
      bytes[2 + 2 * i] = unit & 255; bytes[3 + 2 * i] = unit >> 8;
    }
    return new Blob([bytes], {type:'text/csv;charset=utf-16le'});
  }
  return new Blob([encoding === 'bom' ? '\uFEFF' : '', text], {type:'text/csv;charset=utf-8'});
}
const keyPath = (path, key) => path + '/' + key.replace(/~/g, '~0').replace(/\//g, '~1');
export function jsonTable(input, expandPath = '') {
  if (input.length > 5_000_000) throw new Error('Use up to 5 million characters.');
  const source = parseJson(input, undefined, {onDuplicateKey: ({newValue}) => newValue});
  const records = Array.isArray(source) ? source : [source];
  if (!records.length) throw new Error('The input has no records.');
  const columns = new Set(), arrays = new Set(), rows = [];
  let totalValues = 0;
  function flatten(object, path, out, depth) {
    if (depth > 80) throw new Error('Use at most 80 nested levels.');
    if (Array.isArray(object)) arrays.add(path);
    if (object && typeof object === 'object' && !isLosslessNumber(object) && !Array.isArray(object) && Object.keys(object).length) {
      for (const [key, item] of Object.entries(object)) flatten(item, keyPath(path, key), out, depth + 1);
    } else {
      if (out.size >= maxCols) throw new Error('Use no more than 256 fields.');
      out.set(path || '$', object);
    }
  }
  function add(row) {
    totalValues += row.size;
    if (totalValues > 300000) throw new Error('The expanded table exceeds 300,000 cells.');
    for (const column of row.keys()) columns.add(column);
    checkSize(rows.length + 1, columns.size);
    rows.push(row);
  }
  for (const record of records) {
    const base = new Map();
    flatten(record, '', base, 0);
    const items = base.get(expandPath);
    if (expandPath && Array.isArray(items) && items.length) {
      base.delete(expandPath);
      for (const item of items) {
        const row = new Map(base);
        flatten(item, expandPath, row, 0);
        add(row);
      }
    } else add(base);
  }
  return { headers: [...columns], arrays:[...arrays].filter(Boolean), rows: rows.map(row => [...columns].map(key => {
    if (!row.has(key)) return '';
    const value = row.get(key);
    return typeof value === 'object' && !isLosslessNumber(value) ? stringifyJson(value) : value;
  })) };
}

// ExcelJS exposes cached false and zero through cell.result even when its
// convenience cell.value object omits the result property.
export function worksheetTable(sheet, dates) {
  const width = sheet.columnCount, height = sheet.rowCount;
  checkSize(height, width);
  let uncached = 0;
  function readCell(cell) {
    let value = cell.value;
    if (value && typeof value === 'object' && ('formula' in value || 'sharedFormula' in value)) {
      value = cell.master.result;
      if (value == null) uncached++;
    }
    if (value == null) return '';
    if (value instanceof Date) return dates === 'day' ? value.toISOString().slice(0, 10) : value.toISOString();
    if (typeof value === 'number' && Number.isSafeInteger(value) && /^0{2,255}$/.test(cell.numFmt || ''))
      return (value < 0 ? '-' : '') + String(Math.abs(value)).padStart(cell.numFmt.length,'0');
    if (typeof value !== 'object') return value;
    if ('richText' in value) return value.richText.map(part => part.text).join('');
    if ('text' in value) return value.text;
    if ('error' in value) return value.error;
    return '';
  }
  const rows = Array.from({length:height}, (_,i) => Array.from({length:width}, (_,j) => readCell(sheet.getCell(i+1, j+1))));
  return {headers:rows.shift()?.map(String) ?? [], rows, uncached};
}
/** @param {Blob} file @param {string[]} extract */
export async function readOfficeZip(file, extract) {
  if (!file || file.size > 25 * 1024 * 1024) throw new Error('Choose an Office file up to 25 MiB.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const { unzipSync } = await import('fflate');
  let total = 0;
  const parts = unzipSync(bytes, {filter(entry) {
    total += entry.originalSize;
    if (entry.originalSize > 32 * 1024 * 1024 || total > 100 * 1024 * 1024) throw new Error('This Office file is too large to expand in the browser.');
    return extract.includes(entry.name);
  }});
  return { bytes, parts };
}
