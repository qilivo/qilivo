import { message } from './ui-language.mjs';
import { emailAddress } from './text-identifiers.mjs';

export function integer(text, label, min, max) {
  const value = Number(text);
  if (!/^\d+$/.test(text) || !Number.isSafeInteger(value) || value < min || value > max)
    throw new Error(label + ' must be a whole number from ' + min + ' to ' + max + '.');
  return value;
}
const characterSets = {upper:'ABCDEFGHIJKLMNOPQRSTUVWXYZ', lower:'abcdefghijklmnopqrstuvwxyz', digits:'0123456789', symbols:'!#$%&()*+,-./:;<=>?@[]^_{|}~'};
export function randomIndex(limit) {
  const cutoff = 0x100000000 - 0x100000000 % limit;
  const value = new Uint32Array(1);
  do { crypto.getRandomValues(value); } while (value[0] >= cutoff);
  return value[0] % limit;
}
export function password(values) {
  const length = integer(values.length, 'Length', 8, 128);
  const sets = Object.entries(characterSets).filter(([key]) => values[key]).map(([, chars]) => chars);
  if (!sets.length) throw new Error('Select at least one character set.');
  const alphabet = sets.join('');
  for (;;) {
    const result = Array.from({length}, () => alphabet[randomIndex(alphabet.length)]).join('');
    if (sets.every(set => [...result].some(char => set.includes(char)))) return result;
  }
}
export function countText(text) {
  if (!Intl.Segmenter) throw new Error('This browser needs Intl.Segmenter to count Unicode words and characters.');
  let words = 0, characters = 0;
  for (const segment of new Intl.Segmenter('en', {granularity:'word'}).segment(text))
    if (segment.isWordLike) words++;
  const graphemes = new Intl.Segmenter('en', {granularity:'grapheme'}).segment(text)[Symbol.iterator]();
  while (!graphemes.next().done) characters++;
  // CRLF counts once, as do Unicode hard breaks in pasted documents.
  const lines = text ? text.split(/\r\n|[\r\n\v\f\u0085\u2028\u2029]/u).length : 0;
  return [
    message('Words: {0}', words),
    message('Characters: {0}', characters),
    message('Lines: {0}', lines),
  ].join('\n');
}
export function uniqueLines(text, trim, ignoreCase) {
  const lines = text.split(/\r\n|[\r\n]/);
  const newline = /[\r\n]$/.test(text);
  if (newline) lines.pop();
  const seen = new Set();
  const unique = lines.filter(line => {
    let key = trim ? line.trim() : line;
    if (ignoreCase) key = key.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return unique.join('\n') + (newline ? '\n' : '');
}
const ipv4 = /\b(?:\d{1,3}\.){3}\d{1,3}\b/;
// Check grouped subscriber numbers before shorter patterns to avoid leaving
// the last digits of e.g. +380 67 123 45 67 in the redacted text.
const phone = /(?:\+\d{1,3}[- .]\d{1,2}[- .](?:\d{2}[- .]){3}\d{2}|(?:\+\d{1,3}[- .]?)?(?:\(\d{2,4}\)[- .]?|\b\d{2,4}[- .])\d{2,4}[- .](?:\d{2}[- .]\d{2}|\d{3,4})|\+\d{7,15})\b/;
const identifier = new RegExp([emailAddress, ipv4, phone].map(re => re.source).join('|'), 'gu');
export function candidates(text) {
  const findings = [];
  for (const match of text.matchAll(identifier)) {
    const value = match[0];
    const type = value.includes('@') ? 'Email' : /^\d+\.\d+\.\d+\.\d+$/.test(value) ? 'IPv4 address' : 'Phone';
    if (type === 'IPv4 address' && value.split('.').some(part => Number(part) > 255)) continue;
    if (findings.length === 500) throw new Error('More than 500 candidates found. Review this text in smaller sections.');
    findings.push({start:match.index, end:match.index + value.length, type});
  }
  return findings;
}
export function redact(text, matches) {
  let cursor = 0;
  const parts = [];
  for (const item of matches) {
    parts.push(text.slice(cursor, item.start), '[REDACTED]');
    cursor = item.end;
  }
  return parts.join('') + text.slice(cursor);
}
export function decodeJwt(text) {
  const parts = text.trim().split('.');
  if (parts.length !== 3 || !/^[\w-]*$/.test(parts[2])) throw new Error('Enter a three-part base64url JWT.');
  function decode(part) {
    if (!/^[\w-]+$/.test(part) || part.length % 4 === 1) throw new Error();
    const binary = atob(part.replaceAll('-', '+').replaceAll('_', '/'));
    const object = JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(Uint8Array.from(binary, ch => ch.charCodeAt(0))));
    if (!object || typeof object !== 'object' || Array.isArray(object)) throw new Error();
    return JSON.stringify(object, null, 2);
  }
  try { return 'Signature not verified.\n\nHeader\n' + decode(parts[0]) + '\n\nClaims\n' + decode(parts[1]); }
  catch { throw new Error('The header and claims must be base64url-encoded UTF-8 JSON objects.'); }
}
export function uuidList(count) {
  const length = integer(count, 'Number of UUIDs', 1, 1000);
  return Array.from({length}, () => {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = bytes[6] & 0x0f | 0x40;
    bytes[8] = bytes[8] & 0x3f | 0x80;
    const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
    return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
  }).join('\n');
}
const DAY = 86_400_000;
function calendarDay(text) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) throw new Error('Use dates in YYYY-MM-DD format.');
  const time = Date.parse(text + 'T00:00:00Z');
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0,10) !== text) throw new Error('Enter a valid calendar date.');
  return time / DAY;
}
export function epoch(values) {
  const source = values.input.trim();
  if (values.mode === 'to') {
    const match = /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/i.exec(source);
    if (!match) throw new Error('Enter an ISO date and time including Z or a numeric offset, for example 2024-01-01T00:00:00Z.');
    calendarDay(match[1]);
    const time = Date.parse(source);
    if (!Number.isFinite(time)) throw new Error('Enter a valid date and time.');
    return (values.units === 'seconds' ? time / 1000 : time) + ' ' + values.units;
  }
  const valid = values.units === 'seconds' ? /^[+-]?\d+(?:\.\d{1,3})?$/ : /^[+-]?\d+$/;
  if (!valid.test(source)) throw new Error('Enter an integer timestamp, or seconds with up to three decimal places.');
  const negative = source.startsWith('-');
  const [whole, fraction = ''] = source.replace(/^[+-]/, '').split('.');
  let millis = values.units === 'seconds' ? BigInt(whole) * 1000n + BigInt(fraction.padEnd(3,'0')) : BigInt(whole);
  if (negative) millis = -millis;
  const day = new Date(Number(millis));
  if (!Number.isFinite(day.getTime())) throw new Error('This timestamp falls outside the supported date range.');
  return day.toISOString();
}
// Offsets at which a sentence begins. The Unicode sentence rules keep "end. next" together
// when the following word starts with a lower-case letter, because it could follow an
// abbreviation. Text that needs sentence case is usually all lower-case, so those
// boundaries are added here; dotted initials and abbreviations such as "p.m." or "e.g."
// still do not start a sentence.
function sentenceStarts(input, locale) {
  const starts = new Set([0]);
  for (const {index} of new Intl.Segmenter(locale, {granularity:'sentence'}).segment(input)) starts.add(index);
  // Match at the beginning of a run only. Long punctuation-only inputs must
  // not rescan every remaining suffix looking for a following word.
  for (const match of input.matchAll(/(?<![.!?…])([.!?…]+)["'”’»)\]]*\s+["'“‘«(\[]*(?=\p{L})/gu)) {
    if (match[1] === '.' && /(?:^|[\s(\[«“"'])(?:\p{L}\.)*\p{L}$/u.test(input.slice(Math.max(0, match.index - 16), match.index)))
      continue;
    starts.add(match.index + match[0].length);
  }
  return [...starts].sort((a, b) => a - b);
}
export function convertCase({input, mode, locale, except = ''}) {
  const exceptions = new Set(except.split(',').map(word => word.trim()).filter(Boolean));
  // Transform complete words for context-sensitive mappings such as final sigma.
  const words = new Intl.Segmenter(locale, {granularity:'word'});
  const starts = mode === 'sentence' ? sentenceStarts(input, locale) : [];
  const output = [];
  let next = 0, first = false;
  for (const {segment, index, isWordLike} of words.segment(input)) {
    while (next < starts.length && starts[next] <= index) { first = true; next++; }
    if (!isWordLike) { output.push(segment); continue; }
    if (exceptions.has(segment)) output.push(segment);
    else if (mode === 'upper') output.push(segment.toLocaleUpperCase(locale));
    else {
      let value = segment.toLocaleLowerCase(locale);
      if (mode === 'title' || (mode === 'sentence' && first))
        value = value.replace(/\p{L}/u, letter => letter.toLocaleUpperCase(locale));
      output.push(value);
    }
    first = false;
  }
  return output.join('');
}
function weekday(day) { return ((day + 4) % 7 + 7) % 7; }
export function dateDuration({start, end, inclusive, business, holidays = ''}) {
  const first = calendarDay(start), last = calendarDay(end);
  if (last < first) throw new Error('The end date must be on or after the start date.');
  const days = last - first + (inclusive ? 1 : 0);
  let count = days;
  if (business) {
    count = Math.floor(days / 7) * 5;
    for (let i = 0; i < days % 7; i++) if (![0,6].includes(weekday(first + i))) count++;
  }
  const excluded = new Set(holidays.split(/\r\n|[\r\n]/).map(val => val.trim()).filter(Boolean).map(calendarDay));
  for (const day of excluded)
    if (day >= first && day < first + days && (!business || ![0,6].includes(weekday(day)))) count--;
  return count + (count === 1 ? ' day' : ' days');
}
const sizeUnits = {B:1n, kB:1000n, MB:1000n**2n, GB:1000n**3n, TB:1000n**4n, KiB:1024n, MiB:1024n**2n, GiB:1024n**3n, TiB:1024n**4n};
export function fileSize({input, from, to, count}) {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(input.trim());
  if (!match || input.length > 40) throw new Error('Enter a non-negative decimal size, for example 1.5.');
  const fraction = match[2] ?? '';
  const denominator = 10n ** BigInt(fraction.length) * sizeUnits[to];
  const numerator = BigInt(match[1] + fraction) * sizeUnits[from] * BigInt(integer(count,'Number of files',1,1_000_000_000));
  let result = (numerator / denominator).toString();
  let remainder = numerator % denominator;
  if (remainder) result += '.';
  while (remainder) { remainder *= 10n; result += remainder / denominator; remainder %= denominator; }
  return result + ' ' + to;
}
