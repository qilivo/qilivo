// OCR and statement imports have no cell types. Exempt only a complete amount
// (or a lone dash/sign), never a numeric prefix followed by an expression.
const gap = '[ \\u00a0\\u202f]';
const number = [
  '\\d+(?:[.,]\\d*)?', '[.,]\\d+',
  '\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?',
  '\\d{1,3}(?:\\.\\d{3})+(?:,\\d+)?',
  "\\d{1,3}(?:['’ \\u00a0\\u202f]\\d{3})+(?:[.,]\\d+)?",
].join('|');
const currency = '\\p{Sc}';
const value = '(?:' + number + ')(?:[eE][+-]?\\d+)?';
const amount = '(?:' + currency + gap + '?' + value + '|' + value + '(?:' + gap + '?(?:%|' + currency + '))?)';
const harmless = gap + '*(?:[+-]|(?:[+-]' + gap + '?)?' + amount + ')' + gap + '*$';
const plain = new RegExp('^' + harmless, 'u');
export const plainAmount = (text) => plain.test(String(text));

// Some spreadsheet importers ignore whitespace or formatting marks. Keep
// controls outside the amount exemption, including a leading tab before digits.
const prefix = '[\\p{Z}\\p{Cf}\\x00-\\x08\\x0b\\x0c\\x0e-\\x1f]*[=+@\\-\\t\\r\\n＝＋－＠]';
// Typed text is kept as text, including signed IDs and JSON strings such as "-0".
export const formulaText = new RegExp('^' + prefix, 'u');
// Papa.unparse accepts a stateless RegExp as escapeFormulae for untyped inputs.
export const formulaRisk = new RegExp('^(?!' + harmless + ')' + prefix, 'u');
