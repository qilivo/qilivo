import assert from 'node:assert/strict';
import test from 'node:test';
import { parseDocument, compareDocuments, compareInputs, maxChangesShown } from '../src/lib/json-diff.ts';

function compare(left, right) {
  return compareDocuments(parseDocument(left), parseDocument(right));
}

test('ignores object key order, whitespace, JSON escape spelling and numeric spelling', () => {
  const left = '{"first": 10.000, "second": [true, null, "a"], "zero": -0, "large": 1e1000}';
  const right = '{"large": 100e998, "zero": 0.000, "second": [true,null,"\\u0061"], "first": 1e1}';
  assert.equal(compare(left, right).total, 0);
});

test('preserves numeric precision for long identifiers and decimals', () => {
  for (const [left, right] of [
    ['9007199254740992', '9007199254740993'],
    ['1.0000000000000000000001', '1'],
    ['1e99999', '2e99999'],
    ['1e-99999', '0'],
  ]) assert.deepEqual(compare(left, right).changes, [{kind: 'Changed', path: '', before: left, after: right}]);
});

test('compares array positions, nested keys and JSON Pointer escape characters', () => {
  const result = compare('{"a/b~": [1, null], "gone": false}', '{"a/b~": [2, null, true], "fresh": null}');
  assert.equal(result.total, 4);
  assert.deepEqual(result.changes.map(({kind, path}) => [kind, path]), [
    ['Changed', '/a~1b~0/0'], ['Added', '/a~1b~0/2'], ['Removed', '/gone'], ['Added', '/fresh'],
  ]);
});

test('handles root type changes, an empty key and prototype-like keys', () => {
  assert.equal(compare('[]', '{}').changes[0].path, '');
  const diff = compare('{"":0,"__proto__":{"x":1}}', '{"":1,"__proto__":{"x":2}}');
  assert.deepEqual(diff.changes.map(change => change.path), ['/', '/__proto__/x']);
});

test('rejects incorrect JSON, ambiguous duplicate keys and non-JSON whitespace', () => {
  for (const text of [' ', '{}x', '[1,]', '01', '[NaN]', '[1.]', '{"x":1 "y":2}', '"\\x41"', '[1,\u00a02]', '{"a":3,"\\u0061":4}'])
    assert.throws(() => parseDocument(text), Error);
  assert.throws(() => parseDocument('{\r\n"a":1,\r\n"a":2}'), /Line 3, column 1.*appears twice/);
});

test('enforces size, depth and output budgets on boundary inputs', () => {
  assert.equal(parseDocument('"' + 'a'.repeat(199_998) + '"').length, 199_998);
  assert.throws(() => parseDocument(' '.repeat(200_001)), /200,000/);
  parseDocument('['.repeat(100) + '0' + ']'.repeat(100));
  assert.throws(() => parseDocument('['.repeat(101) + '0' + ']'.repeat(101)), /nested levels/);
  const result = compare('[]', JSON.stringify(Array.from({length: 350}, (_, i) => i)));
  assert.equal(result.total, 350);
  assert.equal(result.changes.length, maxChangesShown);
});

test('keeps literal markup inert in result previews and shortens large output', () => {
  const text = '<img src=x onerror=alert(1)>';
  const result = compare('null', JSON.stringify({text}));
  assert.equal(result.changes[0].after, '{"text": ' + JSON.stringify(text) + '}');
  assert.match(compare('null', JSON.stringify('x'.repeat(300))).changes[0].after, /…$/);
});

test('shows the first differing character after a shared prefix and preserves both full strings', () => {
  const prefix = 'heading '.repeat(100);
  const suffix = ' ending'.repeat(80);
  const left = JSON.stringify(prefix + 'A' + suffix);
  const right = JSON.stringify(prefix + 'B' + suffix);
  const [change] = compare(left, right).changes;
  assert.deepEqual(change.full, {before: left, after: right});
  for (const [side, letter] of [['before', 'A'], ['after', 'B']]) {
    assert.equal(change[side][change.highlight[side]], letter);
    assert.match(change[side], /^….*…$/);
    assert.ok(change[side].length <= 242);
  }
});

test('distinguishes suffix additions and removals and exact numeric prefixes', () => {
  const prefix = 'x'.repeat(600);
  for (const [left, right, beforeChar, afterChar] of [
    [JSON.stringify(prefix), JSON.stringify(prefix + '!'), '"', '!'],
    [JSON.stringify(prefix + '!'), JSON.stringify(prefix), '!', '"'],
    ['1'.repeat(600), '1'.repeat(600) + '9', undefined, '9'],
  ]) {
    const [change] = compare(left, right).changes;
    assert.notEqual(change.before, change.after);
    assert.equal(change.before[change.highlight.before], beforeChar);
    assert.equal(change.after[change.highlight.after], afterChar);
    assert.deepEqual(change.full, {before: left, after: right});
  }
});

test('keeps previews and highlighted characters on Unicode code point boundaries', () => {
  const prefix = '😀'.repeat(200);
  const suffix = '😀'.repeat(200);
  const [change] = compare(JSON.stringify(prefix + '🚀' + suffix), JSON.stringify(prefix + '🚒' + suffix)).changes;
  for (const [side, emoji] of [['before', '🚀'], ['after', '🚒']]) {
    assert.ok(change[side].isWellFormed());
    assert.equal(String.fromCodePoint(change[side].codePointAt(change.highlight[side])), emoji);
  }
});

test('only offers the full value on truncated sides, including added and removed objects', () => {
  const value = '{"id": 900719925474099312345, "note": ' + JSON.stringify('<tag>'.repeat(120)) + '}';
  const document = '{"info":' + value + '}';
  const [added] = compare('{}', document).changes;
  const [removed] = compare(document, '{}').changes;
  assert.deepEqual(added.full, {after: value});
  assert.deepEqual(removed.full, {before: value});
  assert.match(added.after, /…$/);
  assert.equal(removed.before, added.after);
  const small = JSON.stringify('x'.repeat(222));
  const large = JSON.stringify('x'.repeat(222) + 'z'.repeat(300));
  const [changed] = compare(small, large).changes;
  assert.equal(changed.before, small);
  assert.deepEqual(changed.full, {after: large});
  assert.equal(changed.before[changed.highlight.before], '"');
  assert.equal(changed.after[changed.highlight.after], 'z');
});

test('reports errors independently for both inputs and treats null as a valid document', () => {
  const errors = compareInputs(['', '[']);
  assert.equal(errors.ok, false);
  assert.match(errors.errors[0], /Paste/);
  assert.match(errors.errors[1], /Line 1/);
  assert.deepEqual(compareInputs(['null', 'null']), {ok: true, total: 0, changes: []});
});
