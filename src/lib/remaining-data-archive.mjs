import { Unzip, UnzipInflate, zipSync, strFromU8 } from 'fflate';
import { digest, readBytes } from './remaining-data-crypto.mjs';
const maxFiles = 500,
  maxFile = 32 * 1024 * 1024,
  maxTotal = 64 * 1024 * 1024;
const textDecoder = new TextDecoder('utf-8');
const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = (n >>> 1) ^ (n & 1 ? 0xedb88320 : 0);
  return n;
});
function directory(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    u16 = (i) => view.getUint16(i, true),
    u32 = (i) => view.getUint32(i, true);
  let end = bytes.length - 22;
  while (
    end >= Math.max(0, bytes.length - 65557) &&
    !(u32(end) === 0x06054b50 && end + 22 + u16(end + 20) === bytes.length)
  )
    end--;
  if (
    end < 0 ||
    end < bytes.length - 65557 ||
    u16(end + 4) !== 0 ||
    u16(end + 6) !== 0 ||
    u16(end + 8) !== u16(end + 10)
  )
    throw new Error('Incomplete or multi-volume ZIP.');
  const count = u16(end + 10);
  let pos = u32(end + 16),
    total = 0;
  if (count > 1500 || pos + u32(end + 12) !== end) throw new Error('Unsupported ZIP directory.');
  const map = new Map();
  for (let n = 0; n < count; n++) {
    if (pos + 46 > end || u32(pos) !== 0x02014b50) throw new Error('Invalid ZIP directory.');
    const flags = u16(pos + 8),
      length = u16(pos + 28),
      size = u32(pos + 24),
      mode = (u32(pos + 38) >>> 16) & 0xf000;
    const name = strFromU8(bytes.subarray(pos + 46, pos + 46 + length), !(flags & 2048));
    if (flags & 1) throw new Error('Password-protected ZIP files are unsupported.');
    if (!name.endsWith('/')) {
      const path = safePath(name);
      if (mode && mode !== 0x8000) throw new Error('ZIP contains special file entries.');
      total += size;
      if (size > maxFile || total > maxTotal || map.size >= maxFiles || map.has(path))
        throw new Error('Duplicate path or ZIP size limit exceeded.');
      map.set(path, { size, crc: u32(pos + 16) });
    }
    pos += 46 + length + u16(pos + 30) + u16(pos + 32);
  }
  if (pos !== end) throw new Error('Invalid ZIP directory length.');
  return map;
}
export function safePath(raw) {
  const path = raw.replaceAll('\\', '/');
  if (
    !path ||
    path.length > 512 ||
    path.startsWith('/') ||
    /^[a-z]:/i.test(path) ||
    /[\u0000-\u001f]/.test(path) ||
    path.split('/').some((s) => ['', '..', '.', '__proto__', 'constructor', 'prototype'].includes(s))
  )
    throw new Error('Unsafe or unsupported archive path: ' + raw);
  return path;
}
function zipEntries(bytes) {
  const expected = directory(bytes);
  const records = [],
    seen = new Set();
  let total = 0;
  const reader = new Unzip((entry) => {
    if (entry.name.endsWith('/')) return;
    const name = safePath(entry.name);
    if (seen.has(name) || records.length >= maxFiles || entry.originalSize > maxFile)
      throw new Error('Duplicate path or archive entry limit exceeded.');
    seen.add(name);
    const parts = [];
    let length = 0;
    const result = { name, bytes: null };
    records.push(result);
    entry.ondata = (error, chunk, final) => {
      if (error) throw error;
      length += chunk.length;
      total += chunk.length;
      if (length > maxFile || total > maxTotal)
        throw new Error('Expanded archive exceeds the permitted size.');
      parts.push(chunk.slice());
      if (final) {
        const data = new Uint8Array(length);
        let n = 0;
        for (const p of parts) {
          data.set(p, n);
          n += p.length;
        }
        result.bytes = data;
      }
    };
    entry.start();
  });
  reader.register(UnzipInflate);
  for (let i = 0; i < bytes.length; i += 8192)
    reader.push(bytes.subarray(i, i + 8192), i + 8192 >= bytes.length);
  if (!records.length || records.length !== expected.size || records.some((r) => !r.bytes))
    throw new Error('No complete set of regular files found in this ZIP.');
  for (const record of records) {
    const meta = expected.get(record.name);
    let crc = 0xffffffff;
    for (const b of record.bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ b) & 255];
    if (!meta || meta.size !== record.bytes.length || meta.crc !== (crc ^ 0xffffffff) >>> 0)
      throw new Error('ZIP entry failed its integrity check: ' + record.name);
  }
  return records;
}
async function gunzip(data) {
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  const chunks = [];
  let count = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      count += value.length;
      if (count > maxTotal + 2_000_000) throw new Error('Expanded TAR exceeds 64 MiB.');
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
}
function tarEntries(bytes) {
  const records = [],
    seen = new Set();
  let pos = 0,
    total = 0,
    nextName = '',
    complete = false;
  const field = (b) => textDecoder.decode(b).replace(/\0.*$/s, '').trimEnd();
  while (pos + 512 <= bytes.length) {
    const h = bytes.subarray(pos, pos + 512);
    if (h.every((x) => x === 0)) {
      complete = pos + 1024 <= bytes.length && bytes.subarray(pos).every((x) => x === 0);
      break;
    }
    const sum = h.reduce((s, b, i) => s + (i >= 148 && i < 156 ? 32 : b), 0);
    if (parseInt(field(h.subarray(148, 156)).trim(), 8) !== sum)
      throw new Error('Invalid TAR header checksum.');
    const octal = field(h.subarray(124, 136)).trim();
    if (!/^[0-7]+$/.test(octal)) throw new Error('Unsupported TAR size field.');
    const size = parseInt(octal, 8);
    if (size > maxFile || pos + 512 + size > bytes.length)
      throw new Error('Incomplete or oversized TAR entry.');
    const body = bytes.subarray(pos + 512, pos + 512 + size);
    pos += 512 + Math.ceil(size / 512) * 512;
    const type = String.fromCharCode(h[156]);
    if (type === 'x') {
      const entries = field(body).split('\n');
      nextName = entries.find((x) => /^\d+ path=/.test(x))?.replace(/^\d+ path=/, '') ?? '';
      continue;
    }
    if (type === 'L') {
      nextName = field(body);
      continue;
    }
    const prefix = field(h.subarray(345, 500));
    const name = (nextName || (prefix ? prefix + '/' : '') + field(h.subarray(0, 100))).replace(
      /^(\.\/)+/,
      '',
    );
    nextName = '';
    if (type !== '0' && type !== '\0') continue;
    const path = safePath(name);
    total += size;
    if (total > maxTotal || records.length >= maxFiles || seen.has(path))
      throw new Error('Duplicate path or TAR limit exceeded.');
    seen.add(path);
    records.push({ name: path, bytes: body });
  }
  if (!complete) throw new Error('Incomplete TAR or unexpected data after its end.');
  if (!records.length) throw new Error('No regular files found in this TAR.');
  return records;
}
export async function openArchive(file, rank) {
  const bytes = await readBytes(file),
    zip = bytes[0] === 80 && bytes[1] === 75;
  if (rank === 77 && !zip) throw new Error('Choose a ZIP file.');
  if (rank === 105 && zip) throw new Error('Choose a TAR or TAR.GZ file.');
  return zip
    ? zipEntries(bytes)
    : tarEntries(bytes[0] === 31 && bytes[1] === 139 ? await gunzip(bytes) : bytes);
}
export function packed(entries, name = 'files.zip') {
  if (entries.length > maxFiles || !entries.length) throw new Error('Choose 1 to 500 files.');
  const files = Object.create(null);
  let total = 0;
  for (const e of entries) {
    const path = safePath(e.name);
    total += e.bytes.length;
    if (Object.hasOwn(files, path) || total > maxTotal)
      throw new Error('Duplicate names or total size above 64 MiB.');
    files[path] = e.bytes;
  }
  return { name, blob: new Blob([zipSync(files, { level: 3 })], { type: 'application/zip' }) };
}
export async function archiveReport(entries) {
  const rows = [];
  for (const { name, bytes } of entries)
    rows.push({ path: name, bytes: bytes.length, sha256: await digest(bytes) });
  return JSON.stringify(rows, null, 2);
}
