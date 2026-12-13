import assert from 'node:assert/strict';
import test from 'node:test';
import { countText } from '../src/lib/text-operations.mjs';

test('word counter recognizes Unicode line breaks and treats CRLF as one break', () => {
  assert.equal(countText('猫\u2028한\u2029का\u0085é'), 'Words: 4\nCharacters: 7\nLines: 4');
  assert.equal(countText('a\r\nb\rc\nd\ve\ff\n'), 'Words: 6\nCharacters: 12\nLines: 7');
  assert.equal(countText(''), 'Words: 0\nCharacters: 0\nLines: 0');
});

test('word counter segments unspaced Japanese and counts visible graphemes', () => {
  for (const [input, words, characters] of [
    ['猫です。犬です。', 4, 8],
    ['한글 한글', 2, 5],
    ['मेरा नाम', 2, 5],
    ['L’été déjà e\u0301 👩‍💻', 3, 14],
  ]) {
    assert.equal(countText(input), 'Words: ' + words + '\nCharacters: ' + characters + '\nLines: 1', input);
  }
});
