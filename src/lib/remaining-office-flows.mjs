import Papa from 'papaparse';
import { formulaRisk } from './csv-safety.mjs';
import { inspectJpeg } from './exif.mjs';
import { archive, wordInspection, fileStem, textFile, zipFile } from './remaining-office-docs.mjs';

async function inspect(file) {
  const label = file.name.toLowerCase();
  if (/\.jpe?g$/.test(label)) {
    const report = inspectJpeg(new Uint8Array(await file.arrayBuffer()));
    return {
      Format: 'JPEG',
      'EXIF block count': report.blocks.length,
      'Other metadata': report.other.join(', '),
      ...Object.fromEntries(
        report.blocks.flatMap((b, i) => b.fields.map(([k, v]) => ['Block ' + (i + 1) + ' ' + k, v])),
      ),
    };
  }
  if (/\.docx$/.test(label)) {
    const result = wordInspection(await archive(file));
    return {
      Format: 'DOCX',
      ...Object.fromEntries(result.properties),
      'Directly hidden runs': result.hidden.length,
      'Style rules that can hide text': result.hiddenTextStyles,
      Comments: result.comments.length,
      'Header paragraphs': result.headers.length,
      'Footer paragraphs': result.footers.length,
      'Embedded files': result.attachments.length,
      'Tracked edits': result.revisions,
    };
  }
  if (/\.pdf$/.test(label)) {
    const { reader } = await import('./pdf-read.mjs'),
      pdf = await reader(new Uint8Array(await file.arrayBuffer()));
    try {
      if (pdf.numPages > 300) throw Error('Choose up to 300 pages per PDF.');
      const meta = await pdf.getMetadata();
      let annotations = 0;
      for (let n = 1; n <= pdf.numPages; n++)
        annotations += (await (await pdf.getPage(n)).getAnnotations()).length;
      const groups = Array.from((await pdf.getOptionalContentConfig()) || []);
      return {
        Format: 'PDF',
        Pages: pdf.numPages,
        Author: meta.info.Author || '',
        Title: meta.info.Title || '',
        Creator: meta.info.Creator || '',
        Producer: meta.info.Producer || '',
        'Creation date': meta.info.CreationDate || '',
        XMP: !!meta.metadata,
        Annotations: annotations,
        'Embedded files': (await pdf.getAttachments())?.size || 0,
        'Optional content groups': groups.length,
      };
    } finally {
      await pdf.loadingTask.destroy();
    }
  }
  throw Error('Choose PDF, DOCX, or JPEG files.');
}
export async function inventory(files, rank) {
  const rows = [['File', 'Field', 'Value']],
    reports = [];
  for (const file of files) {
    const metadata = await inspect(file);
    reports.push({ file: file.name, metadata });
    for (const [k, v] of Object.entries(metadata)) rows.push([file.name, k, v]);
  }
  const report =
    rank === 156
      ? 'Review the listed fields and hidden-content counts, then inspect the visible contents of each intended release copy.\n\n' +
        JSON.stringify(reports, null, 2)
      : JSON.stringify(reports, null, 2);
  return {
    report,
    files: [
      rank === 156
        ? textFile('document-review.txt', report)
        : textFile('metadata.csv', Papa.unparse(rows, { escapeFormulae: formulaRisk }), 'text/csv;charset=utf-8'),
    ],
  };
}
async function recognize(file, worker, rank) {
  const { openImage } = await import('./pdf-read.mjs'),
    canvas = await openImage(file);
  try {
    const { data } = await worker.recognize(
      canvas,
      {},
      rank === 119 ? { blocks: true, text: true } : { text: true },
    );
    if (!data.text.trim())
      throw Error('No text recognized in ' + file.name + '. Choose a clearer printed image.');
    if (rank !== 119) return data.text;
    const words = (data.blocks || [])
      .flatMap((b) => b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words)))
      .filter((w) => w.text.trim())
      .sort((a, b) => a.bbox.y0 - b.bbox.y0);
    const rows = [];
    for (const word of words) {
      const h = word.bbox.y1 - word.bbox.y0,
        y = (word.bbox.y0 + word.bbox.y1) / 2;
      let row = rows.find((r) => Math.abs(r.y - y) < Math.max(4, h * 0.55));
      if (!row) {
        row = { y, h, words: [] };
        rows.push(row);
      }
      row.words.push(word);
    }
    const table = rows.map((row) => {
      const cells = [];
      for (const word of row.words.sort((a, b) => a.bbox.x0 - b.bbox.x0)) {
        const last = cells.at(-1);
        if (last && word.bbox.x0 - last.x1 < row.h * 0.95) {
          last.text += ' ' + word.text;
          last.x1 = word.bbox.x1;
        } else cells.push({ text: word.text, x0: word.bbox.x0, x1: word.bbox.x1 });
      }
      return cells;
    });
    if (table.length < 2 || !table.some((row) => row.length >= 2))
      throw Error('No separate rows and columns found. Choose a sharper, well-spaced table.');
    const reference = table.reduce((a, b) => (a.length >= b.length ? a : b));
    const columns = reference.map((cell) => cell.x0);
    return table
      .map((row) => {
        const line = Array(columns.length).fill('');
        let last = -1;
        for (const cell of row) {
          let i = columns.reduce(
            (best, x, j) => (Math.abs(x - cell.x0) < Math.abs(columns[best] - cell.x0) ? j : best),
            0,
          );
          i = Math.min(columns.length - 1, Math.max(last + 1, i));
          line[i] += (line[i] ? ' ' : '') + cell.text;
          last = i;
        }
        return line.join('\t');
      })
      .join('\n');
  } finally {
    canvas.width = canvas.height = 0;
  }
}
export async function ocrFiles(rank, files, opts, progress) {
  const { ocrWorker } = await import('./pdf-ocr.mjs'),
    worker = await ocrWorker(opts.language, progress);
  const outputs = {},
    report = [];
  try {
    for (const [i, file] of files.entries()) {
      progress('Reading ' + (i + 1) + ' of ' + files.length + '…');
      const text = await recognize(file, worker, rank);
      if (rank === 119) return { review: text };
      outputs[String(i + 1).padStart(2, '0') + '-' + fileStem(file.name) + '.txt'] = new TextEncoder().encode(
        text,
      );
      report.push(file.name + '\n' + text);
    }
  } finally {
    await worker.terminate();
  }
  return { files: [zipFile('recognized-text.zip', outputs)], report: report.join('\n\n') };
}
export function reviewedTable(value) {
  const r = Papa.parse(value, { delimiter: '\t', skipEmptyLines: true });
  if (r.errors.length || !r.data.length) throw Error('Review the table before saving.');
  return {
    report: r.data.length + ' reviewed rows exported.',
    files: [
      textFile(
        'reviewed-table.csv',
        Papa.unparse(r.data, { escapeFormulae: formulaRisk }),
        'text/csv;charset=utf-8',
      ),
    ],
  };
}
