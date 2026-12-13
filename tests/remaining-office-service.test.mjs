import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import test from 'node:test';
import { strToU8, zipSync } from 'fflate';
import { handleOffice } from '../scripts/remaining-office-service.mjs';

async function submit(body, extraHeaders = {}) {
  const request = Object.assign(Readable.from([Buffer.from(body)]), {
    url: '/_local/office/docx',
    method: 'POST',
    headers: { 'x-qilivo-local': '1', ...extraHeaders },
  });
  const response = {
    writeHead(status) {
      this.status = status;
      return this;
    },
    end(message) {
      this.message = String(message);
      return this;
    },
  };
  assert.equal(await handleOffice(request, response), true);
  return response;
}

test('Office helper rejects unsupported inputs before starting the local engine', async () => {
  const base = {
    '[Content_Types].xml': strToU8('<Types/>'),
    'word/document.xml': strToU8('<document/>'),
  };
  const badFormat = await submit(zipSync({ 'notes.txt': strToU8('plain text') }));
  assert.equal(badFormat.status, 422);
  assert.match(badFormat.message, /format/);
  const linkedImage = await submit(
    zipSync({
      ...base,
      'word/_rels/document.xml.rels': strToU8(
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          '<Relationship Id="picture" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" TargetMode="External" Target="https://example.org/figure.png"/>' +
          '</Relationships>',
      ),
    }),
  );
  assert.equal(linkedImage.status, 422);
  assert.match(linkedImage.message, /externally linked/);
  const embedded = await submit(zipSync({ ...base, 'word/embeddings/note.txt': strToU8('sample') }));
  assert.equal(embedded.status, 422);
  assert.match(embedded.message, /embedded/);
  const tooLarge = await submit(new Uint8Array(), { 'content-length': String(26 * 1024 * 1024) });
  assert.equal(tooLarge.status, 413);
});
