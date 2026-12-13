// Keep each number's original spelling for display and compare its exact decimal
// value. Converting an identifier to a JavaScript Number can erase differences.
type Decimal = { literal: string; normalized: string };
type Value = string | boolean | null | Decimal | Value[] | Map<string, Value>;
type Sides<T> = { before?: T; after?: T };
type Change = Sides<string> & {
  kind: 'Added' | 'Removed' | 'Changed';
  path: string;
  full?: Sides<string>;
  highlight?: Sides<number>;
};

export const maxCharacters = 200_000;
export const maxDepth = 100;
export const maxChangesShown = 100;

function decimal(literal: string): Decimal {
  const [signed, exponent = '0'] = literal.toLowerCase().split('e');
  const [whole, fraction = ''] = signed.replace(/^-/, '').split('.');
  const digits = (whole + fraction).replace(/^0+/, '');
  if (!digits) return { literal, normalized: '0' };
  const significant = digits.replace(/0+$/, '');
  const power = BigInt(exponent) + BigInt(digits.length - significant.length - fraction.length);
  const sign = signed.startsWith('-') ? '-' : '';
  return { literal, normalized: sign + significant + 'e' + power };
}

export function parseDocument(text: string): Value {
  if (text.length > maxCharacters) throw new Error('Use 200,000 characters or fewer in this box.');
  if (!text.trim()) throw new Error('Paste a JSON value in this box.');
  const whitespace = /[\t\n\r ]*/y;
  const token = /"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[Ee][+-]?\d+)?|true|false|null/y;
  let position = 0;
  function skipSpace() {
    whitespace.lastIndex = position;
    whitespace.exec(text);
    position = whitespace.lastIndex;
  }
  function fail(message: string): never {
    const lines = text.slice(0, position).split(/\r\n|\r|\n/);
    throw new Error(`Line ${lines.length}, column ${lines[lines.length - 1].length + 1}. ${message}`);
  }
  function take(symbol: string): boolean {
    if (text[position] !== symbol) return false;
    position++;
    skipSpace();
    return true;
  }
  function readToken(): string {
    token.lastIndex = position;
    const match = token.exec(text);
    if (!match) fail('Check the JSON syntax here. Use double quotes around strings and keys.');
    position = token.lastIndex;
    skipSpace();
    return match[0];
  }
  function readValue(depth: number): Value {
    if (depth > maxDepth) fail('Use at most 100 nested levels.');
    if (take('{')) {
      const object = new Map<string, Value>();
      if (take('}')) return object;
      do {
        if (text[position] !== '"') fail('Put an object key in double quotes.');
        const keyPosition = position;
        const key: string = JSON.parse(readToken());
        if (object.has(key)) {
          position = keyPosition;
          fail('This key appears twice in the same object. Give each key a unique name.');
        }
        if (!take(':')) fail('Add a colon after the object key.');
        object.set(key, readValue(depth + 1));
        if (take('}')) return object;
      } while (take(','));
      fail('Add a comma between properties or close the object with }.');
    }
    if (take('[')) {
      const array: Value[] = [];
      if (take(']')) return array;
      do {
        array.push(readValue(depth + 1));
        if (take(']')) return array;
      } while (take(','));
      fail('Add a comma between items or close the array with ].');
    }
    const raw = readToken();
    if (raw[0] === '"') return JSON.parse(raw);
    if (raw === 'null') return null;
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    return decimal(raw);
  }
  skipSpace();
  const value = readValue(0);
  if (position !== text.length) fail('Remove the extra characters after this JSON value.');
  return value;
}

function isDecimal(value: Value): value is Decimal {
  return value !== null && typeof value === 'object' && 'literal' in value;
}

function* pieces(value: Value): Generator<string> {
  if (value instanceof Map) {
    yield '{';
    let first = true;
    for (const [key, child] of value) {
      if (!first) yield ', ';
      first = false;
      yield JSON.stringify(key) + ': ';
      yield* pieces(child);
    }
    yield '}';
  } else if (Array.isArray(value)) {
    yield '[';
    for (const [index, child] of value.entries()) {
      if (index) yield ', ';
      yield* pieces(child);
    }
    yield ']';
  } else {
    yield isDecimal(value) ? value.literal : JSON.stringify(value);
  }
}

const previewLength = 240;

function characterBoundary(text: string, index: number): number {
  const unit = text.charCodeAt(index);
  return unit >= 0xdc00 && unit <= 0xdfff ? index - 1 : index;
}

function firstDifference(left: string, right: string): number {
  const end = Math.min(left.length, right.length);
  let index = 0;
  while (index < end && left[index] === right[index]) index++;
  return characterBoundary(left, index);
}

function shortenValues(change: Change) {
  const { before, after } = change;
  if ((before?.length ?? 0) <= previewLength && (after?.length ?? 0) <= previewLength) return;
  const difference = before !== undefined && after !== undefined ? firstDifference(before, after) : undefined;
  // Keep enough context to identify the value, with the first change inside both windows.
  const start = before !== undefined && difference !== undefined && difference >= previewLength - 48
    ? characterBoundary(before, difference - 48) : 0;
  for (const side of ['before', 'after'] as const) {
    const text = change[side];
    if (text === undefined) continue;
    let mark = difference;
    if (text.length > previewLength) {
      const end = characterBoundary(text, Math.min(text.length, start + previewLength));
      (change.full ??= {})[side] = text;
      change[side] = (start ? '…' : '') + text.slice(start, end) + (end < text.length ? '…' : '');
      if (difference !== undefined) mark = difference - start + (start ? 1 : 0);
    }
    if (mark !== undefined && difference !== undefined && difference < text.length) {
      (change.highlight ??= {})[side] = mark;
    }
  }
}

export function compareDocuments(original: Value, updated: Value) {
  const changes: Change[] = [];
  const path: string[] = [];
  let total = 0;

  function record(kind: Change['kind'], before?: Value, after?: Value) {
    total++;
    if (changes.length >= maxChangesShown) return;
    const pointer = path.map(part => '/' + part.replace(/~/g, '~0').replace(/\//g, '~1')).join('');
    // Only serialize reported changes. Each value belongs to one changed subtree.
    const change: Change = {
      kind,
      path: pointer.length > 512 ? pointer.slice(0, 240) + '…' + pointer.slice(-260) : pointer,
      before: before === undefined ? undefined : Array.from(pieces(before)).join(''),
      after: after === undefined ? undefined : Array.from(pieces(after)).join(''),
    };
    shortenValues(change);
    changes.push(change);
  }
  function child(key: string, left?: Value, right?: Value) {
    path.push(key);
    if (left === undefined) record('Added', undefined, right);
    else if (right === undefined) record('Removed', left);
    else visit(left, right);
    path.pop();
  }
  function visit(left: Value, right: Value) {
    if (left === right) return;
    if (Array.isArray(left) && Array.isArray(right)) {
      for (let i = 0; i < Math.max(left.length, right.length); i++) child(String(i), left[i], right[i]);
    } else if (left instanceof Map && right instanceof Map) {
      for (const [key, value] of left) child(key, value, right.get(key));
      for (const [key, value] of right) if (!left.has(key)) child(key, undefined, value);
    } else if (!(isDecimal(left) && isDecimal(right) && left.normalized === right.normalized)) {
      record('Changed', left, right);
    }
  }
  visit(original, updated);
  return { changes, total };
}

// Both inputs are checked in one pass so a visitor can fix both boxes at once.
export function compareInputs(inputs: readonly [string, string]) {
  const errors: string[] = [];
  const values = inputs.map((input, index) => {
    try {
      return parseDocument(input);
    } catch (cause) {
      errors[index] = cause instanceof Error ? cause.message : 'Check the JSON syntax in this box.';
      return undefined;
    }
  });
  const [left, right] = values;
  if (left === undefined || right === undefined) return { ok: false as const, errors };
  return { ok: true as const, ...compareDocuments(left, right) };
}
