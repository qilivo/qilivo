import test from 'node:test';
import assert from 'node:assert/strict';
import { zipSync } from 'fflate';
import { openArchive } from '../src/lib/remaining-data-archive.mjs';
import { encryptFile, decryptFile } from '../src/lib/remaining-data-crypto.mjs';
import { csvOperation } from '../src/lib/remaining-data-csv.mjs';
import { privacyOperation } from '../src/lib/remaining-data-privacy.mjs';

test('the archive reader rejects damaged payloads, incomplete directories and truncated tar files', async () => {
  const bytes = zipSync({ 'one.txt': new TextEncoder().encode('archived content') }, { level: 0 });
  assert.equal((await openArchive(new File([bytes], 'ok.zip'), 77))[0].name, 'one.txt');
  const damaged = bytes.slice();
  damaged[30 + 'one.txt'.length] ^= 1;
  await assert.rejects(openArchive(new File([damaged], 'bad.zip'), 77), /integrity/);
  await assert.rejects(openArchive(new File([bytes.slice(0, -2)], 'short.zip'), 77), /Incomplete/);
  await assert.rejects(openArchive(new File([new Uint8Array(512)], 'short.tar'), 105), /Incomplete/);
});

test('authenticated encryption protects the bytes and original filename', async () => {
  const file = new File(['private text'], 'private.txt');
  const { blob } = await encryptFile(file, 'local passphrase');
  const restored = await decryptFile(blob, 'local passphrase');
  assert.equal(restored.name, file.name);
  assert.equal(await restored.blob.text(), await file.text());
  const bytes = new Uint8Array(await blob.arrayBuffer());
  bytes[bytes.length - 1] ^= 1;
  await assert.rejects(decryptFile(new Blob([bytes]), 'local passphrase'), /authenticate/);
});

test('comparison supports reordered columns and rejects ambiguous join keys', async () => {
  const v = { input: 'id,value\n01,12', second: 'value,id\n15,01', columns: 'id', delimiter: ',' };
  const output = await csvOperation(110, v);
  assert.match(output.files[0].text, /value,12,15/);
  await assert.rejects(csvOperation(70, { ...v, mode: 'join', second: 'id,n\n01,a\n01,b' }), /unique/);
});

test('HAR export discards credentials, private URL parts, headers and hidden fields', () => {
  const entry = {
    request: {
      method: 'POST',
      url: 'https://user:private@example.org/private?private#private',
      headers: [{ name: 'private', value: 'private' }],
      postData: { text: 'private' },
    },
    response: { content: { text: 'private' } },
    _extra: 'private',
  };
  const output = privacyOperation(106, { input: JSON.stringify({ log: { entries: [entry] } }) }).files[0]
    .text;
  assert.ok(!output.includes('private'));
  assert.equal(JSON.parse(output).log.entries[0].request.url, 'https://example.org/');
});

test('GeoJSON geometry removal drops geometry and precision metadata', () => {
  const input = JSON.stringify({
    type: 'FeatureCollection',
    bbox: [1, 2, 3, 4],
    features: [
      {
        type: 'Feature',
        id: 'home',
        bbox: [1, 2, 3, 4],
        properties: { location: 'Home' },
        geometry: { type: 'Point', coordinates: [13.42, 52.51, 300] },
      },
    ],
  });
  const result = privacyOperation(170, { input, mode: 'remove', count: '2' });
  assert.deepEqual(JSON.parse(result.files[0].text), {
    type: 'FeatureCollection',
    features: [{ type: 'Feature', geometry: null, properties: {} }],
  });
});

test('date shifts change each date and preserve intervals within each subject', async () => {
  const input = 'subject,date\nA,2024-02-28\nA,2024-03-01\nB,2024-03-01';
  const result = await csvOperation(164, {
    input,
    columns: 'date',
    subject: 'subject',
    delimiter: ',',
    secret: 'test-only',
    count: '1',
  });
  const days = result.files[0].text
    .trim()
    .split(/\r?\n/)
    .slice(1)
    .map((r) => Date.parse(r.split(',')[1]));
  assert.equal(Math.abs(days[0] - Date.parse('2024-02-28')), 86400000);
  assert.equal(days[1] - days[0], 172800000);
  assert.equal(Math.abs(days[2] - Date.parse('2024-03-01')), 86400000);
});
