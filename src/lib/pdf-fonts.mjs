import { StandardFonts } from 'pdf-lib';

// The standard PDF fonts hold Western European characters only. Text with other letters
// is set in Liberation Sans, which ships with the PDF assets and covers Latin, Greek and
// Cyrillic. The font is fetched from this site the first time such text is used.
const fontUrl = '/pdf-assets/standard_fonts/LiberationSans-Regular.ttf';
let download;
function fontBytes() {
  download ??= fetch(fontUrl).then(response => {
    if (!response.ok) throw new Error('The bundled PDF font could not be loaded.');
    return response.arrayBuffer();
  }).catch(error => { download = undefined; throw error; });
  return download;
}

const plain = text => String(text).replace(/[\t\n\r]/g, '');
// The characters of Windows-1252, which the standard fonts are written with.
const western = new Set(new TextDecoder('windows-1252').decode(Uint8Array.from({length:224}, (_, i) => i + 32)));
const isWestern = text => [...plain(text)].every(symbol => western.has(symbol));
function encodable(font, text) {
  try { font.encodeText(plain(text)); return true; } catch { return false; }
}

// Returns a font of the document that can draw all of the given text.
//   subset   embed only the glyphs that are drawn; turn it off for form fields, whose
//            text a PDF reader may change later.
//   lenient  return a test for single characters instead of refusing unsupported text.
export async function fontFor(doc, text, {standard = StandardFonts.Helvetica, subset = true, lenient = false} = {}) {
  if (isWestern(text)) {
    const basic = await doc.embedFont(standard);
    if (encodable(basic, text)) return lenient ? {font:basic, shows:() => true} : basic;
  }
  const [{default:fontkit}, bytes] = await Promise.all([import('@pdf-lib/fontkit'), fontBytes()]);
  doc.registerFontkit(fontkit);
  const font = await doc.embedFont(bytes, {subset});
  if (lenient) return {font, shows:symbol => characters(font).has(symbol.codePointAt(0))};
  assertShown(font, text);
  return font;
}
const sets = new WeakMap();
function characters(font) {
  if (!sets.has(font)) sets.set(font, new Set(font.getCharacterSet()));
  return sets.get(font);
}
// Refuses text with characters that the Unicode font would draw as empty boxes.
export function assertShown(font, text) {
  const known = characters(font);
  const missing = [...new Set(plain(text))].filter(symbol => !known.has(symbol.codePointAt(0)));
  if (missing.length)
    throw new Error('The built-in PDF font cannot show these characters: ' + missing.slice(0, 12).join(' ') + '. Use Latin, Greek or Cyrillic text.');
}
// True when the text needs the Unicode font instead of a standard PDF font.
export const beyondWestern = text => !isWestern(text);
