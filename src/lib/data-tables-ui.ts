import { parseTable, typedTable, tableCsv, encodeCsv, jsonTable, readOfficeZip, worksheetTable } from './tables.mjs';
import type { Workbook } from 'exceljs';
import { clearToolResult } from './support.mjs';
import { toolRun } from './tool-run.mjs';
import type { LosslessNumber } from 'lossless-json';

export function initTables(root: HTMLElement) {
  const operation = toolRun();
  const rank = Number(root.dataset.tables);
  const csvInput = rank === 19 || rank === 29;
  const get = <T extends HTMLElement>(name: string) => root.querySelector<T>('[data-' + name + ']')!;
  const source = get<HTMLTextAreaElement>('source'), select = (id: string) => get<HTMLSelectElement>(id);
  const status = get('status'), review = get('review'), options = get('options'), table = get('table');
  const link = get<HTMLAnchorElement>('download'), sheet = select('sheet');
  let workbook: Workbook | undefined, current: {headers:string[], rows: (string | number | boolean | LosslessNumber)[][]} | undefined;
  let version = 0, selection = 0, url = '';
  const delimiter = () => select('delimiter')?.value === 'tab' ? '\t' : (select('delimiter')?.value ?? ',');
  function clearOutput() {
    clearToolResult(root);
    if (url) URL.revokeObjectURL(url);
    url = ''; link.hidden = true; link.removeAttribute('href');
  }
  function reset() {
    version++;
    clearOutput(); current = undefined; review.hidden = true; status.textContent = '';
    if (rank === 18) get('formula-note').hidden = true;
  }
  function render() {
    reset();
    try {
      if (rank === 18) {
        const ws = workbook?.worksheets[Number(sheet.value)];
        if (!ws || !ws.actualRowCount) throw new Error('Choose a workbook and a sheet containing data.');
        const sheetData = worksheetTable(ws, select('date').value);
        current = sheetData;
        if (sheetData.uncached) {
          const note = get('formula-note');
          note.hidden = false;
          note.textContent = sheetData.uncached === 1 ? '1 formula has no saved result. Its CSV cell will be empty.' :
            sheetData.uncached + ' formulas have no saved result. Their CSV cells will be empty.';
          note.textContent += ' To include those values, recalculate and save the workbook first.';
        }
      } else if (csvInput) current = parseTable(source.value, delimiter(), get<HTMLInputElement>('header').checked);
      else {
        const expansion = select('expand').value;
        const data = jsonTable(source.value, expansion);
        select('expand').replaceChildren(new Option('Keep arrays in one cell',''), ...data.arrays.map((key:string) => new Option('One row per item in ' + key,key)));
        if (data.arrays.includes(expansion)) select('expand').value = expansion;
        current = data;
      }
      const data = current!;
      options.replaceChildren();
      if (csvInput || rank === 30) {
        const fieldset = document.createElement('fieldset');
        const legend = document.createElement('legend');
        legend.textContent = csvInput ? 'Column types' : 'Columns to export';
        fieldset.append(legend);
        data.headers.forEach((h,i) => {
          const label = document.createElement('label');
          if (csvInput) {
            const type = document.createElement('select');
            type.dataset.column = String(i);
            type.append(new Option('Text','text'),new Option('Number','number'),new Option('Boolean','boolean'));
            label.append(h,type);
          } else {
            const box = document.createElement('input');
            box.type = 'checkbox'; box.checked = true; box.dataset.column = String(i);
            label.className = 'inline-choice'; label.append(box, ' ' + h);
          }
          fieldset.append(label);
        });
        options.append(fieldset);
      }
      table.replaceChildren();
      for (const [i,row] of [data.headers,...data.rows.slice(0,10)].entries()) {
        const tr = document.createElement('tr');
        for (const value of row) {
          const cell = document.createElement(i ? 'td' : 'th');
          if (!i) cell.scope = 'col';
          cell.textContent = String(value); tr.append(cell);
        }
        table.append(tr);
      }
      review.hidden = false;
      status.textContent = data.rows.length + ' data rows, ' + data.headers.length + ' columns. Preview shows up to 10 rows.';
    } catch (error) { status.textContent = error instanceof Error ? error.message : 'Could not read this table.'; }
  }
  get('preview').addEventListener('click',render);
  source?.addEventListener('input',() => { selection++; reset(); });
  get('example')?.addEventListener('click',() => { selection++; source.value = source.placeholder; render(); });
  for (const id of ['delimiter','header','date','expand']) get(id)?.addEventListener('change',() => { if (current) render(); else reset(); });
  // Changes to export settings invalidate in-flight work and the download.
  // Keep column selections intact when the user switches decimal separator.
  for (const id of ['safe','encoding','decimal','options']) get(id)?.addEventListener('change',() => {
    version++;
    clearOutput();
    if (current) status.textContent = current.rows.length + ' data rows, ' + current.headers.length + ' columns. Preview shows up to 10 rows.';
  });
  sheet?.addEventListener('change',render);
  get<HTMLInputElement>('file')?.addEventListener('change',async event => {
    const f = (event.target as HTMLInputElement).files?.[0];
    if (!f) return;
    const token = ++selection; reset(); source.value = '';
    try {
      if (f.size > 5_000_000) throw new Error('Choose a CSV up to 5 MB.');
      const bytes = new Uint8Array(await f.arrayBuffer());
      const value = new TextDecoder(bytes[0] === 255 && bytes[1] === 254 ? 'utf-16le' : bytes[0] === 254 && bytes[1] === 255 ? 'utf-16be' : 'utf-8',{fatal:true}).decode(bytes);
      if (token !== selection) return;
      source.value = value; render();
    } catch { if (token === selection) status.textContent = 'Choose a UTF-8 or BOM-marked UTF-16 CSV up to 5 MB.'; }
  });
  get<HTMLInputElement>('book')?.addEventListener('change',async event => {
    reset(); const token = ++selection;
    workbook = undefined; sheet.replaceChildren(); sheet.disabled = true;
    const f = (event.target as HTMLInputElement).files?.[0];
    if (!f) return;
    status.textContent = 'Reading workbook…';
    try {
      const {bytes} = await readOfficeZip(f, []);
      const {default: Excel} = await import('exceljs');
      const book = new Excel.Workbook();
      await book.xlsx.load(bytes.buffer);
      if (token !== selection) return;
      if (!book.worksheets.length) throw new Error('No worksheets found.');
      workbook = book;
      sheet.replaceChildren(...book.worksheets.map((ws,i) => new Option(ws.name,String(i))));
      sheet.disabled = false; render();
    } catch (error) { if (token === selection) status.textContent = error instanceof Error ? error.message : 'Could not read this workbook.'; }
  });
  get('export').addEventListener('click',async () => {
    if (!current) return;
    const token = ++version; clearOutput();
    operation.start();
    try {
      const data = current;
      let blob: Blob, name: string;
      if (csvInput) {
        const types = Array.from(root.querySelectorAll<HTMLSelectElement>('select[data-column]'),s => s.value);
        const rows = typedTable(data,types,rank === 19,select('decimal')?.value === ',' ? ',' : '.');
        if (rank === 29) {
          const records = rows.map((row: unknown[]) => Object.fromEntries(data.headers.map((h,i) => [h,row[i]])));
          blob = new Blob([JSON.stringify(records,null,2)],{type:'application/json'}); name = 'records.json';
        } else {
          const {default: Excel} = await import('exceljs');
          const book = new Excel.Workbook(), ws = book.addWorksheet('Data');
          ws.addRow(data.headers); ws.addRows(rows);
          blob = new Blob([await book.xlsx.writeBuffer()],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}); name = 'table.xlsx';
        }
      } else {
        const columns = rank === 30 ? Array.from(root.querySelectorAll<HTMLInputElement>('[data-column]:checked'),el => Number(el.dataset.column)) : data.headers.map((_,i) => i);
        if (!columns.length) throw new Error('Select at least one column.');
        const csv = tableCsv([data.headers,...data.rows].map(row => columns.map(i => row[i])), delimiter(),get<HTMLInputElement>('safe').checked);
        blob = encodeCsv(csv,select('encoding').value); name = 'table.csv';
      }
      if (token !== version) return;
      url = URL.createObjectURL(blob); link.href = url; link.download = name;
      link.textContent = 'Download ' + name; link.hidden = false; status.textContent = 'Your file is ready.';
      operation.success();
    } catch (error) {
      if (token !== version) return;
      status.textContent = error instanceof Error ? error.message : 'Could not export.';
      operation.error();
    }
  });
}
