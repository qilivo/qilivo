import { PDFArray, PDFDict, PDFName, PDFNumber, PDFRawStream, PDFString, PDFHexString, decodePDFRawStream, StandardFonts } from 'pdf-lib';

const name = PDFName.of;
const permittedFonts = new Set(Object.values(StandardFonts).filter(font => !['Symbol','ZapfDingbats'].includes(font)));
const whitespace = /[\0\t\n\f\r ]/;
const delimiters = /[\0\t\n\f\r ()<>\[\]{}/%]/;

// Keep byte offsets for replacements and treat strings and comments as opaque tokens.
function tokens(source) {
  const result = [];
  for (let i=0; i<source.length;) {
    const start = i, c = source[i++];
    if (whitespace.test(c)) continue;
    if (c === '%') { while (i < source.length && !/[\r\n]/.test(source[i])) i++; continue; }
    if (c === '(') {
      let depth = 1;
      while (i < source.length && depth) {
        const next = source[i++];
        if (next === '\\') i++;
        else if (next === '(') depth++;
        else if (next === ')') depth--;
      }
      if (depth) return null;
    } else if (c === '<' && source[i] !== '<') {
      const end = source.indexOf('>', i);
      if (end < 0) return null;
      i = end + 1;
    } else if ((c === '<' || c === '>') && source[i] === c) i++;
    else if (!delimiters.test(c) || c === '/') { while (i < source.length && !delimiters.test(source[i])) i++; }
    const value = source.slice(start, i);
    // Once a stream becomes opaque the graphics state of any following stream
    // is unknown. Do not edit its text using the previous font by mistake.
    if (value === 'BI' || result.length >= 300000) return null;
    result.push({value,start,end:i});
  }
  return result;
}

const decoder = new TextDecoder('windows-1252');
function streamSource(stream) {
  const decoded = decodePDFRawStream(stream);
  // A PDF stream uses byte offsets. A UTF-8 or Windows-1252 decode changes some bytes.
  const parts = [];
  for (let total=0;;) {
    const bytes = decoded.getBytes(8192);
    if (!bytes.length) break;
    if ((total += bytes.length) > 8_000_000) throw new Error('The editable content stream exceeds 8 MB.');
    parts.push(String.fromCharCode(...bytes));
  }
  return parts.join('');
}

const amount = value => value instanceof PDFNumber ? value.asNumber() : undefined;

// The ToUnicode table of a font lists the character codes that the PDF uses and the text
// each one stands for. Producers write it for the glyphs they embedded.
function unicodeTable(stream, maxCode) {
  const source = streamSource(stream), table = new Map();
  let remaining = 131072;
  const text = hex => {
    const digits = hex.replace(/\s+/g, '');
    if (digits.length > 128) return '';
    if (digits.length <= 2) return String.fromCharCode(parseInt(digits, 16));
    let out = '';
    for (let i=0; i+3<digits.length; i+=4) out += String.fromCharCode(parseInt(digits.slice(i, i+4), 16));
    return out;
  };
  // The supported encodings use one or two bytes. Reject invalid ranges before
  // iterating them, including numbers too large for ++ to advance.
  const code = hex => {
    const digits = hex.replace(/\s+/g, '');
    const n = parseInt(digits, 16);
    return digits.length <= 4 && n <= maxCode ? n : NaN;
  };
  const set = (key, value) => {
    if (--remaining < 0) throw new RangeError('Invalid font mapping');
    if (Number.isInteger(key) && value && !/[\0�]/.test(value)) table.set(key, value);
  };
  for (const [,body] of source.matchAll(/beginbfchar([\s\S]*?)endbfchar/g))
    for (const [,from,to] of body.matchAll(/<([0-9A-Fa-f\s]+)>\s*<([0-9A-Fa-f\s]*)>/g)) set(code(from), text(to));
  for (const [,body] of source.matchAll(/beginbfrange([\s\S]*?)endbfrange/g))
    for (const [,low,high,to,list] of body.matchAll(/<([0-9A-Fa-f\s]+)>\s*<([0-9A-Fa-f\s]+)>\s*(?:<([0-9A-Fa-f\s]*)>|\[([^\]]*)\])/g)) {
      const first = code(low), last = code(high);
      if (!(first <= last)) continue;
      if (list !== undefined) {
        const values = [...list.matchAll(/<([0-9A-Fa-f\s]*)>/g)];
        for (let c=first; c<=last && c-first<values.length; c++) set(c, text(values[c-first][1]));
      } else {
        const start = text(to);
        if (!start) continue;
        // A range advances the last UTF-16 unit of its first target by one per code.
        for (let c=first; c<=last; c++)
          set(c, start.slice(0,-1) + String.fromCharCode(start.charCodeAt(start.length-1) + c - first));
      }
    }
  return table;
}

// Widths are in thousandths of the font size, as in the PDF font dictionaries.
function simpleWidths(font) {
  const first = amount(font.lookup(name('FirstChar'))), list = font.lookupMaybe(name('Widths'), PDFArray);
  if (first === undefined || !list) return;
  const missing = amount(font.lookupMaybe(name('FontDescriptor'), PDFDict)?.lookup(name('MissingWidth'))) ?? 0;
  const values = [];
  for (let i=0; i<list.size(); i++) values.push(amount(list.lookup(i)));
  return {of: code => values[code - first] ?? missing, listed: code => values[code - first] > 0};
}
function compositeWidths(descendant) {
  const fallback = amount(descendant.lookup(name('DW'))) ?? 1000, table = new Map();
  const list = descendant.lookupMaybe(name('W'), PDFArray);
  let remaining = 131072;
  for (let i=0; list && i+1<list.size();) {
    const first = amount(list.lookup(i)), next = list.lookup(i+1);
    if (!Number.isInteger(first) || first < 0 || first > 65535) return;
    if (next instanceof PDFArray) {
      if (next.size() + first > 65536 || (remaining -= next.size()) < 0) return;
      for (let j=0; j<next.size(); j++) table.set(first+j, amount(next.lookup(j)) ?? fallback);
      i += 2;
    } else {
      const last = amount(next), width = amount(list.lookup(i+2));
      if (!Number.isInteger(last) || last < first || last > 65535 || width === undefined ||
          (remaining -= last - first + 1) < 0) return;
      for (let c=first; c<=last; c++) table.set(c, width);
      i += 3;
    }
  }
  return {of: code => table.get(code) ?? fallback, listed: code => table.get(code) > 0};
}

const cache = new WeakMap();
// Describes how one font of a page turns character codes into text and widths, or returns
// nothing when the font cannot be edited safely.
function fontDetails(resources, key) {
  if (!key?.startsWith('/')) return;
  const f = resources?.lookupMaybe(name('Font'), PDFDict)?.lookupMaybe(name(key.slice(1)), PDFDict);
  if (!f) return;
  if (cache.has(f)) return cache.get(f) || undefined;
  let details;
  try { details = describeFont(f); } catch { details = undefined; }
  cache.set(f, details || null);
  return details;
}
function describeFont(f) {
  const subtype = String(f.get(name('Subtype')));
  const base = f.lookupMaybe(name('BaseFont'), PDFName)?.decodeText() ?? '';
  const label = base.replace(/^[A-Z]{6}\+/, '').replace(/-Identity-H$/, '') || 'Embedded font';
  const encoding = f.lookup(name('Encoding')), mapping = f.lookup(name('ToUnicode'));
  const used = new Set();
  if (subtype === '/Type1' && permittedFonts.has(base) && !mapping && (!encoding || String(encoding) === '/WinAnsiEncoding')) {
    // A standard PDF font that the viewer supplies itself. Its metrics come from pdf-lib.
    const asciiOnly = !encoding;
    return {standard:base, label:base, bytes:1, asciiOnly, used,
      text: code => code < 32 || (asciiOnly && code > 126) ? undefined : decoder.decode(Uint8Array.of(code))};
  }
  if (subtype === '/Type0') {
    if (String(encoding) !== '/Identity-H' || !(mapping instanceof PDFRawStream)) return;
    const descendant = f.lookupMaybe(name('DescendantFonts'), PDFArray)?.lookupMaybe(0, PDFDict);
    const widths = descendant && compositeWidths(descendant);
    if (!widths) return;
    const table = unicodeTable(mapping, 65535);
    return {label, bytes:2, used, width:widths.of, listed:widths.listed, table, text: code => table.get(code)};
  }
  if (subtype !== '/Type1' && subtype !== '/TrueType' && subtype !== '/MMType1') return;
  const widths = simpleWidths(f);
  if (!widths) return;
  if (mapping instanceof PDFRawStream) {
    const table = unicodeTable(mapping, 255);
    return {label, bytes:1, used, width:widths.of, listed:widths.listed, table, text: code => table.get(code)};
  }
  if (String(encoding) !== '/WinAnsiEncoding') return;
  // Without a Unicode table an embedded subset only holds the glyphs that the document
  // already shows, so the replacement is limited to those. A font that is not embedded
  // comes from the reader's system and has the whole Windows character set.
  const descriptor = f.lookupMaybe(name('FontDescriptor'), PDFDict);
  const embedded = ['FontFile','FontFile2','FontFile3'].some(entry => descriptor?.has(name(entry)));
  return {label, bytes:1, used, width:widths.of, listed:widths.listed, onlyUsed:embedded,
    text: code => code < 32 || code === 127 || [129,141,143,144,157].includes(code) ? undefined : decoder.decode(Uint8Array.of(code))};
}

function operandBytes(token) {
  const body = token.value.slice(1,-1);
  return token.value[0] === '(' ? PDFString.of(body).asBytes() : PDFHexString.of(body.replace(/\s+/g, '')).asBytes();
}
// Reads the strings and spacing adjustments of one text-showing instruction.
function showing(font, operands) {
  const pieces = [];
  for (const token of operands) {
    if (/^[(<]/.test(token.value) && !token.value.startsWith('<<')) {
      const bytes = operandBytes(token);
      if (bytes.length % font.bytes) return;
      const codes = [];
      for (let i=0; i<bytes.length; i+=font.bytes) codes.push(font.bytes === 2 ? bytes[i]*256 + bytes[i+1] : bytes[i]);
      for (const code of codes) font.used.add(code);
      pieces.push(codes);
    } else if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(token.value)) pieces.push(Number(token.value));
    else return;
  }
  return pieces;
}
// A gap this wide between two strings is a space between words, not kerning.
const wordGap = -180;
function blockText(font, pieces) {
  const first = pieces.findIndex(Array.isArray), last = pieces.findLastIndex(Array.isArray);
  let text = '';
  for (const [i,piece] of pieces.entries()) {
    if (i < first || i > last) continue; // Leading and trailing adjustments only move the pen.
    if (Array.isArray(piece)) {
      for (const code of piece) {
        const value = font.text(code);
        if (value === undefined) return;
        text += value;
      }
    } else if (piece > 300 || piece < -1500) return; // The line is laid out by jumps; keep it as it is.
    else if (piece <= wordGap && !/\s$/.test(text)) text += ' ';
  }
  return text;
}

// Lists the text-showing instructions whose text can be read and replaced. The editor
// passes visibleOnly, because a change to invisible text, such as the layer that text
// recognition puts behind a scanned page, would not show on the page.
export function editableBlocks(doc, {visibleOnly = false} = {}) {
  const found = [];
  for (const [p,page] of doc.getPages().entries()) {
    const contents = page.node.Contents();
    const streams = contents instanceof PDFArray ? contents.asArray() : contents ? [contents] : [];
    const resources = page.node.Resources();
    // The text state belongs to the graphics state: it survives BT and ET, continues in
    // the next content stream of the page, and is saved and restored by q and Q.
    let inText = false, state = {font:undefined, size:0, spacing:0, wordSpacing:0, scale:100, mode:0};
    const saved = [];
    for (const [index,ref] of streams.entries()) {
      const stream = doc.context.lookup(ref);
      if (!(stream instanceof PDFRawStream)) continue;
      const source = streamSource(stream);
      const list = tokens(source);
      if (list === null) break;
      const number = i => Number(list[i]?.value);
      for (const [i,t] of list.entries()) {
        switch (t.value) {
          case 'q': saved.push({...state}); continue;
          case 'Q': if (saved.length) state = saved.pop(); continue;
          case 'BT': inText = true; continue;
          case 'ET': inText = false; continue;
          case 'Tf': state.font = fontDetails(resources, list[i-2]?.value); state.size = number(i-1); continue;
          case 'Tc': state.spacing = number(i-1); continue;
          case 'Tw': state.wordSpacing = number(i-1); continue;
          case 'Tz': state.scale = number(i-1); continue;
          case 'Tr': state.mode = number(i-1); continue;
          case '"': state.wordSpacing = number(i-3); state.spacing = number(i-2); continue;
          case 'gs': {
            // A graphics state dictionary may select a font of its own.
            const setting = resources?.lookupMaybe(name('ExtGState'), PDFDict)?.lookupMaybe(name((list[i-1]?.value ?? '/').slice(1)), PDFDict);
            if (!setting || setting.has(name('Font'))) state.font = undefined;
            continue;
          }
        }
        const font = state.font;
        if (!inText || !font || !['Tj','TJ',"'"].includes(t.value)) continue;
        let from = i-1;
        if (t.value === 'TJ') {
          if (list[from]?.value !== ']') continue;
          while (from > 0 && list[from].value !== '[') from--;
          if (list[from].value !== '[' || i - from > 4000) continue;
        }
        const operands = t.value === 'TJ' ? list.slice(from+1, i-1) : [list[from]].filter(Boolean);
        const pieces = operands.length ? showing(font, operands) : undefined;
        if (!pieces || !pieces.some(Array.isArray)) continue;
        if (!(state.size > 0) || [state.size, state.spacing, state.wordSpacing, state.scale].some(v => !Number.isFinite(v)) || !(state.scale > 0)) continue;
        // Modes 4–7 also use the text as a clipping path for other page elements.
        if (visibleOnly && ![0, 1, 2].includes(state.mode)) continue;
        const text = blockText(font, pieces);
        if (!text || !text.trim()) continue;
        found.push({page:p, index, start:list[from].start, end:t.end, operator:t.value, text, font:font.label, size:state.size,
          asciiOnly:Boolean(font.asciiOnly), details:font, pieces, spacing:state.spacing, wordSpacing:state.wordSpacing, scale:state.scale});
        if (found.length >= 1000) return found;
      }
    }
  }
  return found;
}

const round = value => String(Math.round(value * 1000) / 1000);

export async function replaceBlock(doc, block, text) {
  if (!text || /[\r\n\0]/.test(text)) throw new Error('Enter a single line of replacement text.');
  if (text === block.text) return;
  if (block.asciiOnly && /[^\x20-\x7E]/.test(text)) throw new Error('This block supports basic Latin characters only.');
  const font = block.details;
  let width = font.width;
  const codes = new Map(); // Text of one glyph, or of one ligature, to its character code.
  if (font.standard) {
    const metrics = await doc.embedFont(font.standard);
    width = code => { try { return metrics.widthOfTextAtSize(font.text(code), 1000); } catch { return 500; } };
    for (let code=32; code<256; code++) {
      const value = font.text(code);
      if (value === undefined || codes.has(value)) continue;
      try { metrics.encodeText(value); codes.set(value, code); } catch { /* The font has no such glyph. */ }
    }
  } else {
    const known = font.table ? [...font.table.keys()] : [...Array(256).keys()];
    // A font may hold several glyphs for one character. Prefer the ones that this block
    // already shows, then those used elsewhere in the document, so unchanged letters keep their shape.
    const here = new Set(block.pieces.filter(Array.isArray).flat());
    const rank = code => here.has(code) ? 2 : font.used.has(code) ? 1 : 0;
    for (const code of known.sort((a,b) => rank(b) - rank(a))) {
      const value = font.text(code);
      // A subset font holds only some glyphs. A code is safe when the document already
      // shows it, or when the font lists a width for it; a Unicode table alone may name
      // glyphs that were left out of the subset.
      if (value === undefined || codes.has(value) || !(font.used.has(code) || (!font.onlyUsed && font.listed(code)))) continue;
      codes.set(value, code);
    }
  }
  const longest = Math.max(1, ...[...codes.keys()].map(key => key.length));
  const input = text.normalize('NFC'), pieces = [[]], missing = new Set();
  // A gap of the size used elsewhere in this block stands in for a missing space glyph.
  const gaps = block.pieces.filter(piece => typeof piece === 'number' && piece <= wordGap && piece >= -1500);
  const gap = gaps.length ? gaps.sort((a,b) => a-b)[gaps.length >> 1] : -280;
  for (let at=0; at<input.length;) {
    let size = Math.min(longest, input.length - at);
    while (size > 0 && !codes.has(input.slice(at, at+size))) size--;
    if (size) { pieces.at(-1).push(codes.get(input.slice(at, at+size))); at += size; continue; }
    const symbol = String.fromCodePoint(input.codePointAt(at));
    if (/^[  ]$/.test(symbol)) {
      const other = codes.get(symbol === ' ' ? ' ' : ' ');
      if (other !== undefined) pieces.at(-1).push(other);
      else pieces.push(gap, []);
    } else missing.add(symbol);
    at += symbol.length;
  }
  if (missing.size)
    throw new Error(font.standard
      ? 'This font cannot represent the replacement text. Choose other characters.'
      : 'The font in this PDF has no glyph for: ' + [...missing].join(' ') + '. Use characters that already appear in this font.');
  // Widths without horizontal scaling, in text units.
  const extent = list => list.reduce((sum, piece) => sum + (Array.isArray(piece)
    ? piece.reduce((part, code) => part + width(code) * block.size / 1000 + block.spacing + (font.bytes === 1 && code === 32 ? block.wordSpacing : 0), 0)
    : -piece * block.size / 1000), 0);
  // Outer TJ offsets position the line and the next instruction. Preserve both
  // at the original horizontal scale; neither contributes to editable width.
  const first = block.pieces.findIndex(part => Array.isArray(part) && part.length);
  const last = block.pieces.findLastIndex(part => Array.isArray(part) && part.length);
  const before = extent(block.pieces.slice(first,last+1)), after = extent(pieces);
  if (!(before > 0) || !(after > 0) || !Number.isFinite(before+after)) throw new Error('Choose an editable text block.');
  // Slightly longer text is narrowed to the original width; much longer text would become hard to read.
  if (after > before * 1.25 + .05) throw new Error('The replacement is wider than the original block. Shorten the text to fit.');
  // Shorter text ends with an adjustment, so whatever follows on the line stays where it was.
  if (before - after > .0005 * block.size) pieces.push(-(before - after) * 1000 / block.size);
  const hex = list => '<' + list.map(code => code.toString(16).padStart(font.bytes * 2, '0')).join('').toUpperCase() + '>';
  let replacement = '[' + pieces.filter(piece => !Array.isArray(piece) || piece.length).map(piece => Array.isArray(piece) ? hex(piece) : round(piece)).join(' ') + '] TJ';
  if (after > before + .0005 * block.size) replacement = round(block.scale * before / after) + ' Tz ' + replacement + ' ' + round(block.scale) + ' Tz';
  const offset = list => list.filter(Number.isFinite).reduce((sum, n) => sum + n, 0);
  const leading = offset(block.pieces.slice(0,first)), trailing = offset(block.pieces.slice(last+1));
  if (leading) replacement = '[' + round(leading) + '] TJ ' + replacement;
  if (trailing) replacement += ' [' + round(trailing) + '] TJ';
  if (block.operator === "'") replacement = 'T* ' + replacement;
  const page = doc.getPage(block.page), contents = page.node.Contents();
  const raw = contents instanceof PDFArray ? contents.lookup(block.index) : contents;
  const source = streamSource(raw);
  // Neighbouring instructions may touch the block without a separating space.
  const updated = source.slice(0,block.start) + ' ' + replacement + ' ' + source.slice(block.end);
  const reference = doc.context.register(doc.context.flateStream(Uint8Array.from(updated, ch => ch.charCodeAt(0))));
  if (contents instanceof PDFArray) {
    const items = contents.clone(doc.context);
    items.set(block.index, reference);
    page.node.set(name('Contents'), items);
  } else page.node.set(name('Contents'), reference);
}
