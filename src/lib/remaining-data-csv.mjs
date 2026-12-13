import Papa from 'papaparse';
import { parseTable, checkSize, tableCsv } from './tables.mjs';
import { formulaRisk } from './csv-safety.mjs';
import { projectHmac, mac, hex } from './remaining-data-crypto.mjs';

const output = (name, headers, rows) => ({
  name,
  text: tableCsv([headers, ...rows], ',', true, formulaRisk),
  type: 'text/csv',
});
function columns(table, spec) {
  const names = spec
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean);
  if (!names.length) throw new Error('Enter at least one column name, one name per line.');
  return Array.from(
    new Set(
      names.map((name) => {
        const index = table.headers.indexOf(name);
        if (index < 0) throw new Error('Unknown column: ' + name);
        return index;
      }),
    ),
  );
}
function grouped(rows, cols) {
  const groups = new Map();
  for (const row of rows) {
    const key = JSON.stringify(cols.map((i) => row[i]));
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  return groups;
}
function keys(table, cols) {
  const entries = grouped(table.rows, cols);
  for (const [key, rows] of entries)
    if (rows.length !== 1 || JSON.parse(key).some((x) => !x.trim()))
      throw new Error('Each join key must be present and unique. Check ' + key + '.');
  return entries;
}
function compatible(first, other) {
  if (first.headers.length !== other.headers.length || first.headers.some((h) => !other.headers.includes(h)))
    throw new Error('The two tables must have the same column names.');
  const order = first.headers.map((h) => other.headers.indexOf(h));
  return other.rows.map((row) => order.map((i) => row[i]));
}
function positiveInt(value, min, max) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max)
    throw new Error('Enter a whole number from ' + min + ' to ' + max + '.');
  return n;
}
function isoDate(value) {
  if (!/^\d{4}-\d\d-\d\d$/.test(value)) throw new Error('Use ISO dates formatted YYYY-MM-DD: ' + value);
  const date = new Date(value + 'T00:00:00Z');
  if (!Number.isFinite(+date) || date.toISOString().slice(0, 10) !== value)
    throw new Error('Invalid date: ' + value);
  return date;
}
function cents(v) {
  const m = /^([+-]?)(\d+)(?:\.(\d{1,2}))?$/.exec(v.trim());
  if (!m) throw new Error('Use signed decimal amounts with at most two fractional digits: ' + v);
  return String(BigInt((m[1] === '-' ? '-' : '') + m[2] + (m[3] || '').padEnd(2, '0')));
}
const numRe = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
export async function csvOperation(rank, v) {
  const delim = v.delimiter === 'tab' ? '\t' : v.delimiter || ',';
  if (rank === 109) {
    if (!v.input.trim() || v.input.length > 5_000_000)
      throw new Error('Enter up to 5 million characters of CSV.');
    const parsed = Papa.parse(v.input.replace(/^\uFEFF/, ''), {
      delimiter: delim,
      skipEmptyLines: true,
      preview: 20002,
    });
    if (parsed.errors.length || !parsed.data.length) throw new Error('Check CSV quoting and delimiter.');
    const [raw, ...rows] = parsed.data;
    checkSize(rows.length + 1, raw.length);
    const used = new Set();
    let changed = 0;
    const headers = raw.map((cell, i) => {
      const seed = cell.trim() || 'Column ' + (i + 1);
      let value = seed,
        n = 2;
      while (used.has(value)) value = seed + ' ' + n++;
      used.add(value);
      if (value !== cell) changed++;
      return value;
    });
    const clean = rows.map((row) => {
      if (row.length !== headers.length) throw new Error('Rows must have the same number of columns.');
      return row.map((cell) => {
        const val = cell.trim() || v.missing || '';
        if (val !== cell) changed++;
        return val;
      });
    });
    return {
      summary: changed + ' changed header or data cells.',
      files: [output('clean.csv', headers, clean)],
    };
  }
  const a = parseTable(v.input, delim, true),
    files = [];
  if ([70, 110].includes(rank)) {
    const b = parseTable(v.second, delim, true);
    if (rank === 70 && v.mode === 'append') {
      const rows = [...a.rows, ...compatible(a, b)];
      checkSize(rows.length, a.headers.length);
      return { summary: rows.length + ' rows combined.', files: [output('merged.csv', a.headers, rows)] };
    }
    const ac = columns(a, v.columns),
      bc = columns(b, v.columns);
    const left = keys(a, ac),
      right = keys(b, bc),
      unmatched = [];
    if (rank === 70) {
      const extra = b.headers.map((_, i) => i).filter((i) => !bc.includes(i)),
        reserved = new Set(a.headers);
      const labels = extra.map((i) => {
        let label = b.headers[i];
        while (reserved.has(label)) label = 'right.' + label;
        reserved.add(label);
        return label;
      });
      const rows = [];
      for (const [key, [row]] of left) {
        const other = right.get(key)?.[0];
        rows.push([...row, ...extra.map((i) => other?.[i] ?? '')]);
        if (!other) unmatched.push(['Left', key]);
      }
      for (const key of right.keys()) if (!left.has(key)) unmatched.push(['Right', key]);
      checkSize(rows.length, a.headers.length + labels.length);
      files.push(
        output('joined.csv', [...a.headers, ...labels], rows),
        output('unmatched.csv', ['Table', 'Key'], unmatched),
      );
      return { summary: rows.length + ' left-joined rows; ' + unmatched.length + ' unmatched keys.', files };
    }
    const aligned = compatible(a, b);
    const normalized = keys({ rows: aligned }, ac),
      changes = [];
    for (const [key, [row]] of left) {
      const other = normalized.get(key)?.[0];
      if (!other) changes.push(['Removed', key, '', JSON.stringify(row), '']);
      else
        a.headers.forEach((h, i) => {
          if (row[i] !== other[i]) changes.push(['Changed', key, h, row[i], other[i]]);
        });
    }
    for (const [key, [row]] of normalized)
      if (!left.has(key)) changes.push(['Added', key, '', '', JSON.stringify(row)]);
    return {
      summary: changes.length + ' differences.',
      files: [output('differences.csv', ['Change', 'Key', 'Column', 'Before', 'After'], changes)],
    };
  }
  if (rank === 111) {
    if (v.mode === 'rows') {
      const size = positiveInt(v.count, 1, 20000);
      if (Math.ceil(a.rows.length / size) > 500)
        throw new Error('Choose a larger part size to keep the export under 500 files.');
      for (let i = 0; i < a.rows.length; i += size)
        files.push(output('part-' + (files.length + 1) + '.csv', a.headers, a.rows.slice(i, i + size)));
    } else {
      const groups = grouped(a.rows, columns(a, v.columns));
      if (groups.size > 499)
        throw new Error('Choose columns yielding up to 499 groups so the ZIP also has room for its index.');
      const index = [];
      for (const [key, rows] of groups) {
        const name = 'group-' + (files.length + 1) + '.csv';
        files.push(output(name, a.headers, rows));
        index.push([name, key]);
      }
      files.push(output('index.csv', ['Filename', 'Group values'], index));
    }
    if (!files.length) throw new Error('Add at least one data row.');
    return { summary: files.length + ' files prepared.', files, zip: true };
  }
  if (rank === 136) {
    const groups = grouped(a.rows, columns(a, v.columns)),
      keep = [],
      conflicts = [];
    for (const rows of groups.values()) {
      keep.push(rows[0]);
      const first = JSON.stringify(rows[0]);
      for (const row of rows.slice(1)) if (JSON.stringify(row) !== first) conflicts.push(row);
    }
    return {
      summary:
        a.rows.length -
        keep.length +
        ' duplicates removed; ' +
        conflicts.length +
        ' conflicting rows available for review.',
      files: [output('unique.csv', a.headers, keep), output('conflicts.csv', a.headers, conflicts)],
    };
  }
  if (rank === 155 || rank === 163) {
    const cols = columns(a, v.columns),
      groups = grouped(a.rows, cols),
      threshold = positiveInt(v.count, 1, 20000);
    let small = 0,
      min = Infinity;
    const rows = [];
    for (const [key, g] of groups) {
      min = Math.min(min, g.length);
      if (g.length < threshold) small++;
      if (rank === 155 || g.length >= threshold)
        rows.push([
          ...JSON.parse(key),
          g.length,
          ...(rank === 155 ? [g.length < threshold ? 'Below threshold' : 'Meets threshold'] : []),
        ]);
    }
    return {
      summary:
        rank === 155
          ? (groups.size ? 'Observed k = ' + min + '. ' : 'No data rows. ') +
            small +
            ' groups below threshold.'
          : 'Published ' + rows.length + ' groups; ' + small + ' small groups omitted.',
      files: [
        output(
          'group-counts.csv',
          [...cols.map((i) => a.headers[i]), 'Count', ...(rank === 155 ? ['Threshold check'] : [])],
          rows,
        ),
      ],
    };
  }
  if (rank === 144 || rank === 164 || rank === 176) {
    const cols = columns(a, v.columns),
      masked = new Set(cols);
    const overrides = new Map();
    if (rank === 176 && v.rules?.trim())
      for (const rule of v.rules.trim().split(/\r?\n/)) {
        const eq = rule.lastIndexOf('='),
          i = a.headers.indexOf(rule.slice(0, eq).trim()),
          method = rule.slice(eq + 1).trim();
        if (eq < 1 || i < 0 || !['blank', 'redact', 'pseudonym'].includes(method))
          throw new Error('Check the column name and masking method in ' + rule);
        overrides.set(i, method);
        masked.add(i);
      }
    const useKey = rank !== 176 || [...masked].some((i) => (overrides.get(i) || v.mode) === 'pseudonym');
    const key = useKey ? await projectHmac(v.secret) : null,
      cache = new Map();
    const offset = rank === 164 ? positiveInt(v.count, 1, 3650) : 0;
    const subject = rank === 164 ? columns(a, v.subject)[0] : -1;
    const rows = [];
    for (const row of a.rows) {
      if (rank === 164 && !row[subject]?.trim())
        throw new Error('Every row needs a subject ID for stable date shifting.');
      const changed = [...row];
      for (const i of masked) {
        if (!row[i]) continue;
        const method = overrides.get(i) || v.mode;
        if (rank === 176 && method === 'blank') {
          changed[i] = '';
          continue;
        }
        if (rank === 176 && method === 'redact') {
          changed[i] = '[REDACTED]';
          continue;
        }
        const original = rank === 164 ? row[subject] : row[i];
        if (!cache.has(original)) {
          const bytes = await mac(key, (rank === 164 ? 'shift:' : 'id:') + original);
          if (rank === 164) {
            const value = new DataView(bytes.buffer).getUint32(0) % (offset * 2);
            cache.set(original, value < offset ? value - offset : value - offset + 1);
          } else cache.set(original, 'p_' + hex(bytes.slice(0, 12)));
        }
        if (rank === 164) {
          const date = isoDate(row[i]);
          date.setUTCDate(date.getUTCDate() + cache.get(original));
          if (date.getUTCFullYear() < 0 || date.getUTCFullYear() > 9999)
            throw new Error('Shifted date exceeds the supported four-digit year range.');
          changed[i] = date.toISOString().slice(0, 10);
        } else changed[i] = cache.get(original);
      }
      rows.push(changed);
    }
    let preview;
    if (rank === 176) {
      const comparison = [['Row', 'Column', 'Original', 'Masked']];
      for (let i = 0; i < Math.min(5, rows.length); i++) {
        for (const j of masked) comparison.push([i + 1, a.headers[j], a.rows[i][j], rows[i][j]]);
      }
      preview = 'Preview on this device (first five rows)\n' + tableCsv(comparison, ',', false);
    }
    return {
      summary: rows.length + ' rows processed. Review the exported fields before sharing.',
      preview,
      files: [output(rank === 164 ? 'shifted.csv' : 'masked.csv', a.headers, rows)],
    };
  }
  if (rank === 159) {
    const b = parseTable(v.second, delim, true);
    const extract = (t, spec) => {
      const c = columns(t, spec);
      if (c.length !== 3) throw new Error('Specify date, amount and description columns, one per line.');
      return t.rows.map((r, i) => ({
        row: r,
        index: i + 2,
        key: JSON.stringify([
          isoDate(r[c[0]]).toISOString(),
          cents(r[c[1]]),
          r[c[2]].trim().replace(/\s+/g, ' ').toLowerCase(),
        ]),
      }));
    };
    const aa = extract(a, v.columns),
      bb = extract(b, v.otherColumns),
      ledger = new Map(),
      used = new Set();
    for (const bRow of bb) {
      if (!ledger.has(bRow.key)) ledger.set(bRow.key, []);
      ledger.get(bRow.key).push(bRow);
    }
    const rows = aa.map((record) => {
      const m = ledger.get(record.key)?.pop();
      if (m) used.add(m.index);
      return [
        m ? 'Matched' : 'Statement only',
        record.index,
        m?.index ?? '',
        JSON.stringify(record.row),
        m ? JSON.stringify(m.row) : '',
      ];
    });
    for (const r of bb)
      if (!used.has(r.index)) rows.push(['Ledger only', '', r.index, '', JSON.stringify(r.row)]);
    return {
      summary: used.size + ' matched; ' + (rows.length - used.size) + ' unmatched transactions.',
      files: [
        output(
          'reconciliation.csv',
          ['Status', 'Statement row', 'Ledger row', 'Statement values', 'Ledger values'],
          rows,
        ),
      ],
    };
  }
  if (rank === 179) {
    const profile = a.headers.map((h, i) => {
      const vals = a.rows.map((r) => r[i]).filter((v) => v.trim() !== ''),
        numbers = vals
          .filter((v) => numRe.test(v.trim()))
          .map(Number)
          .filter(Number.isFinite)
          .sort((a, b) => a - b);
      const numeric = vals.length > 0 && numbers.length === vals.length;
      const q = (p) => {
        const at = (numbers.length - 1) * p;
        return numbers[Math.floor(at)] + (numbers[Math.ceil(at)] - numbers[Math.floor(at)]) * (at % 1);
      };
      const spread = numeric ? q(0.75) - q(0.25) : 0;
      const outliers = numeric
        ? numbers.filter((n) => n < q(0.25) - 1.5 * spread || n > q(0.75) + 1.5 * spread).length
        : '';
      return [
        h,
        !vals.length
          ? 'Empty'
          : numeric
            ? 'Numeric'
            : vals.every((v) => /^(true|false)$/i.test(v))
              ? 'Boolean'
              : 'Text',
        a.rows.length - vals.length,
        new Set(vals).size,
        vals.length - new Set(vals).size,
        outliers,
      ];
    });
    return {
      summary: a.rows.length + ' rows profiled; numeric outliers use the 1.5 × IQR rule.',
      files: [
        output(
          'profile.csv',
          ['Column', 'Type', 'Missing', 'Distinct nonempty', 'Repeated nonempty', 'Outliers'],
          profile,
        ),
      ],
    };
  }
  if (rank === 180) {
    const hits = [];
    // Both files pass through the same protection as the other CSV exports.
    // Inspect the original cells so the reported coordinates match the source.
    const inspect = (row, i) => row.forEach((value, j) => {
      if (formulaRisk.test(value)) hits.push([i, j + 1, a.headers[j]]);
    });
    inspect(a.headers, 1);
    a.rows.forEach((row, i) => inspect(row, i + 2));
    return {
      summary: hits.length + ' formula-like cells. The safe copy prefixes each with an apostrophe.',
      files: [
        output('safe.csv', a.headers, a.rows),
        output('flagged-locations.csv', ['Row', 'Column', 'Header'], hits),
      ],
    };
  }
  throw new Error('Unknown table operation.');
}
