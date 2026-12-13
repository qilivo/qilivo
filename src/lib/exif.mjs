import { SaxesParser } from 'saxes';
import { message } from './ui-language.mjs';
// Read JPEG headers without decoding or re-encoding their image data.
export const maxJpegBytes = 25 * 1024 * 1024;
const invalid = () => new Error('This JPEG is incomplete or uses an unsupported structure. Choose another photo.');

function hasPrefix(bytes, start, end, text) {
  if (end - start < text.length) return false;
  for (let i = 0; i < text.length; i++) {
    if (bytes[start + i] !== text.charCodeAt(i)) return false;
  }
  return true;
}

function readTiff(bytes, start, end) {
  const view = new DataView(bytes.buffer, bytes.byteOffset + start, end - start);
  const byteOrder = view.getUint16(0);
  if (byteOrder !== 0x4949 && byteOrder !== 0x4d4d) throw invalid();
  const little = byteOrder === 0x4949;
  const u16 = (p) => view.getUint16(p, little);
  const u32 = (p) => view.getUint32(p, little);
  if (u16(2) !== 42) throw invalid();

  function directory(offset) {
    if (offset < 8) throw invalid();
    const count = u16(offset);
    if (offset + 2 + count * 12 + 4 > view.byteLength) throw invalid();
    const entries = new Map();
    for (let i = 0; i < count; i++) {
      const p = offset + 2 + i * 12;
      entries.set(u16(p), p);
    }
    return entries;
  }

  function valueOffset(p, expectedType, width, maxCount) {
    if (p === undefined || u16(p + 2) !== expectedType) return null;
    const count = u32(p + 4);
    if (!count || count > maxCount) return null;
    const size = width * count;
    const pos = size <= 4 ? p + 8 : u32(p + 8);
    if (pos + size > view.byteLength) throw invalid();
    return { pos, count };
  }

  function ascii(entries, tag) {
    const field = valueOffset(entries.get(tag), 2, 1, 1024);
    if (!field) return '';
    let result = '';
    for (let i = 0; i < field.count; i++) {
      const char = view.getUint8(field.pos + i);
      if (!char) break;
      if (char >= 32 && char < 127) result += String.fromCharCode(char);
    }
    return result.trim();
  }

  function subdirectory(entries, tag) {
    const field = valueOffset(entries.get(tag), 4, 4, 1);
    return field ? directory(u32(field.pos)) : new Map();
  }

  function coordinate(entries, tag, max) {
    const field = valueOffset(entries.get(tag), 5, 8, 3);
    if (field?.count !== 3) return null;
    const dms = [];
    for (let i = 0; i < 3; i++) {
      const p = field.pos + 8 * i;
      const den = u32(p + 4);
      if (!den) return null;
      dms.push(u32(p) / den);
    }
    const [deg, min, sec] = dms;
    const value = deg + min / 60 + sec / 3600;
    return min < 60 && sec < 60 && value <= max ? value : null;
  }

  const main = directory(u32(4));
  const photo = subdirectory(main, 0x8769);
  const gps = subdirectory(main, 0x8825);
  const orientationEntry = valueOffset(main.get(0x0112), 3, 2, 1);
  const orientation = orientationEntry ? u16(orientationEntry.pos) : null;
  const lat = coordinate(gps, 2, 90);
  const lon = coordinate(gps, 4, 180);
  const latRef = ascii(gps, 1);
  const lonRef = ascii(gps, 3);
  const coords = lat !== null && lon !== null && ['N','S'].includes(latRef) && ['E','W'].includes(lonRef)
    ? lat.toFixed(5) + '° ' + latRef + ', ' + lon.toFixed(5) + '° ' + lonRef : '';
  const values = [
    ['Camera make', ascii(main, 0x010f)], ['Camera model', ascii(main, 0x0110)],
    ['Date taken', ascii(photo, 0x9003)], ['Date modified', ascii(main, 0x0132)],
    ['Orientation', orientation === null ? '' : String(orientation)],
    ['GPS coordinates', coords || (gps.size ? 'GPS tags present; coordinates could not be read.' : '')]
  ];
  return { fields: values.filter(([, value]) => value), orientation, unreadable: false };
}

// Preserve byte-identical unrelated properties (including namespace prefixes,
// formatting and non-ASCII content). Only remove complete XML tokens, never
// strings that happen to look like markup inside comments, CDATA or values.
const xmpMain = 'http://ns.adobe.com/xap/1.0/\x00';
export const unsafeXmp = message('This JPEG contains XMP metadata that cannot be edited safely. No copy was created.');
const xmpFailure = () => new Error(unsafeXmp);
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const isGps = name => !name.startsWith('xmlns:') && /^gps/i.test(name.slice(name.lastIndexOf(':') + 1));

function parseXmp(bytes, rewrite = false) {
  const xml = decoder.decode(bytes);
  // A trailing NUL is used by some JPEG writers. Embedded NULs can be UTF-16
  // or a second packet and must never pass a byte-based GPS check.
  const body = xml.replace(/\0+$/, '');
  if (body.includes('\0') || /<!DOCTYPE/i.test(body)) throw xmpFailure();
  if (!/gps|HasExtendedXMP/i.test(body)) return { removed: 0 };
  const parser = new SaxesParser();
  const ranges = [];
  let depth = 0, skipDepth = 0, start = 0, attributeStart = 0;
  parser.on('opentagstart', ({ name }) => {
    if (++depth > 128) throw xmpFailure();
    const at = body.lastIndexOf('<', parser.position - 1);
    attributeStart = at + 1 + name.length;
    if (!skipDepth && isGps(name)) {
      if (depth === 1) throw xmpFailure();
      skipDepth = depth;
      start = at;
    }
  });
  parser.on('attribute', ({ name }) => {
    if (!skipDepth && isGps(name)) ranges.push([attributeStart, parser.position]);
    attributeStart = parser.position;
  });
  parser.on('closetag', () => {
    if (skipDepth === depth) {
      ranges.push([start, parser.position]);
      skipDepth = 0;
    }
    depth--;
  });
  parser.write(body).close();
  if (!rewrite || !ranges.length) return { removed: ranges.length };
  const chunks = [];
  let cursor = 0;
  for (const [a, b] of ranges) {
    chunks.push(xml.slice(cursor, a));
    cursor = b;
  }
  chunks.push(xml.slice(cursor));
  return { removed: ranges.length, text: chunks.join('') };
}

export function inspectJpeg(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length > maxJpegBytes)
    throw new Error('Choose a JPEG up to 25 MiB.');
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8)
    throw new Error('This file is not a JPEG. Choose a .jpg or .jpeg photo.');
  const blocks = [];
  const xmp = [];
  const other = new Set();
  let pos = 2, inScan = false, scanSeen = false, markers = 0, dimensions = null;
  while (pos < bytes.length) {
    // A scan may be followed by another scan or more metadata. Skip stuffed
    // bytes and restart markers only while reading entropy-coded data.
    if (inScan) {
      pos = bytes.indexOf(0xff, pos);
      if (pos === -1) throw invalid();
    }
    const markerStart = pos;
    if (bytes[pos++] !== 0xff) throw invalid();
    while (pos < bytes.length && bytes[pos] === 0xff) pos++;
    const marker = bytes[pos++];
    if (inScan && (marker === 0 || (marker >= 0xd0 && marker <= 0xd7))) continue;
    inScan = false;
    if (++markers > 65536) throw invalid();
    if (marker === 0xd9) {
      if (!dimensions || !scanSeen) throw invalid();
      if (pos !== bytes.length)
        throw new Error('This JPEG has additional data after the image. Choose a single still JPEG without an attached image or video.');
      return { blocks, other: [...other], dimensions, xmp };
    }
    if (marker === 0xd8 || marker === 0 || marker === 1 || (marker >= 0xd0 && marker <= 0xd7) || pos + 2 > bytes.length)
      throw invalid();
    const length = bytes[pos] * 256 + bytes[pos + 1];
    const data = pos + 2;
    const end = pos + length;
    if (length < 2 || end > bytes.length) throw invalid();
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      if (length < 11 || dimensions || length !== 8 + 3 * bytes[data + 5]) throw invalid();
      const height = bytes[data + 1] * 256 + bytes[data + 2];
      const width = bytes[data + 3] * 256 + bytes[data + 4];
      if (!width || !height) throw invalid();
      dimensions = { width, height };
    }
    if (marker === 0xda) {
      if (!dimensions || !bytes[data] || length !== 6 + 2 * bytes[data]) throw invalid();
      inScan = true;
      scanSeen = true;
    }
    if (marker === 0xe1 && hasPrefix(bytes, data, end, 'Exif\x00\x00')) {
      if (blocks.length >= 64) throw invalid();
      let parsed;
      try { parsed = readTiff(bytes, data + 6, end); }
      catch { parsed = { fields: [], orientation: null, unreadable: true }; }
      blocks.push({ start: markerStart, end, ...parsed });
    } else if (marker === 0xe1 && hasPrefix(bytes, data, end, 'http://ns.adobe.com/')) {
      other.add('XMP');
      if (xmp.length >= 4096) throw xmpFailure();
      let unsupported = !hasPrefix(bytes, data, end, xmpMain), gps = false;
      if (!unsupported) {
        try { gps = parseXmp(bytes.subarray(data + xmpMain.length, end)).removed > 0; }
        catch { unsupported = true; }
      }
      xmp.push({ start: markerStart, data, end, unsupported, gps });
    } else if (marker === 0xed) {
      other.add('APP13 (may include IPTC)');
    } else if (marker === 0xfe) {
      other.add('JPEG comments');
    } else if (marker === 0xe2 && hasPrefix(bytes, data, end, 'ICC_PROFILE\x00')) {
      other.add('ICC colour profile');
    }
    pos = end;
  }
  throw invalid();
}

// Extended XMP can split a field name, its value or a UTF-8 sequence across
// unrelated APP1 markers. Never emit an unverified partial packet or silently
// delete an extension (which could include colour corrections or a depth map).
function gpsFreeXmp(bytes, segments) {
  const edits = [];
  let removed = 0;
  for (const segment of segments) {
    if (segment.unsupported) throw xmpFailure();
    if (!segment.gps) continue;
    const packet = parseXmp(bytes.subarray(segment.data + xmpMain.length, segment.end), true);
    if (!packet.removed || !packet.text) throw xmpFailure();
    const body = new TextEncoder().encode(xmpMain + packet.text);
    if (body.length > 65533) throw xmpFailure();
    const data = new Uint8Array(4 + body.length);
    data.set([0xff, 0xe1, (body.length + 2) >> 8, (body.length + 2) & 255]);
    data.set(body, 4);
    edits.push({ start: segment.start, end: segment.end, data });
    removed += packet.removed;
  }
  return { edits, removed };
}
function applyEdits(bytes, edits) {
  const parts = [];
  let cursor = 0;
  for (const edit of [...edits].sort((a, b) => a.start - b.start)) {
    parts.push(bytes.subarray(cursor, edit.start), edit.data);
    cursor = edit.end;
  }
  parts.push(bytes.subarray(cursor));
  return parts;
}

// Removes the GPS properties that XMP metadata repeats from EXIF.
export function removeXmpGps(bytes) {
  const { edits, removed } = gpsFreeXmp(bytes, inspectJpeg(bytes).xmp);
  if (!edits.length) return { bytes, removed: 0 };
  const parts = applyEdits(bytes, edits), copy = new Uint8Array(parts.reduce((size, part) => size + part.length, 0));
  let at = 0;
  for (const part of parts) { copy.set(part, at); at += part.length; }
  return { bytes: copy, removed };
}

export function removeExif(bytes) {
  const { blocks, xmp } = inspectJpeg(bytes);
  // GPS coordinates repeated in XMP would stay in the copy, so they are removed with EXIF.
  const edits = [...blocks.map(block => ({ start: block.start, end: block.end, data: new Uint8Array() })), ...gpsFreeXmp(bytes, xmp).edits];
  return new Blob(applyEdits(bytes, edits), { type: 'image/jpeg' });
}

export async function verifyExifCopy(blob) {
  const image = inspectJpeg(new Uint8Array(await blob.arrayBuffer()));
  if (image.blocks.length) throw new Error('The copy still contains EXIF metadata.');
  if (image.xmp.some(segment => segment.unsupported)) throw xmpFailure();
  if (image.xmp.some(segment => segment.gps)) throw new Error('GPS verification failed.');
  return image;
}

// A synthetic 12 × 8 JPEG with sample camera fields and invented GPS tags.
export function exampleJpeg() {
  const encoded = '/9j/4AAQSkZJRgABAQAAAQABAAD/4QDiRXhpZgAATU0AKgAAAAgABQEPAAIAAAAIAAAASgEQAAIAAAAOAAAAUgESAAMAAAABAAEAAAEyAAIAAAAUAAAAYIglAAQAAAABAAAAdAAAAABFeGFtcGxlAFNhbXBsZSBjYW1lcmEAMjAyNjowMTowMSAxMjowMDowMAAABAABAAIAAAACTgAAAAACAAUAAAADAAAAqgADAAIAAAACVwAAAAAEAAUAAAADAAAAwgAAAAAAAAAzAAAAAQAAAB4AAAABAAAAAAAAAAEAAAAAAAAAAQAAAAcAAAABAAAAAAAAAAH/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAIAAwDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAb/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAABf/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/ALwAAaf/2Q==';
  return Uint8Array.from(atob(encoded), char => char.charCodeAt(0));
}
