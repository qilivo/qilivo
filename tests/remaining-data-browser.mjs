import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash, generateKeyPairSync, verify as verifyNode } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { zipSync, unzipSync, strToU8 } from 'fflate';
import { remainingData } from '../src/data/remaining-data.ts';

export async function testRemainingData({ page, origin, check }) {
  const urls = new Map(remainingData.map(([r, u]) => [r, origin + u]));
  const field = (k) => page.locator('[data-field="' + k + '"]'),
    status = page.locator('[data-extra-status]'),
    links = page.locator('[data-extra-files] a');
  const asFile = (name, data) => ({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(data) });
  const go = (r) => page.goto(urls.get(r));
  async function run() {
    await page.locator('[data-process]').click();
    await page.waitForFunction(
      () => {
        const s = document.querySelector('[data-extra-status]')?.textContent;
        return !!s && s !== 'Processing…';
      },
      {},
      { timeout: 60_000 },
    );
  }
  async function example() {
    await page.locator('[data-demo]').click();
  }
  async function saved(index = 0) {
    const [d] = await Promise.all([page.waitForEvent('download'), links.nth(index).click()]);
    return readFile(await d.path());
  }
  const data = Buffer.from('Qilivo private fixture 76341\n'),
    sum = createHash('sha256').update(data).digest('hex');
  const zip = zipSync({ 'first.txt': data, 'folder/second.txt': strToU8('Two') });
  const tarHeader = Buffer.alloc(512);
  tarHeader.write('one.txt');
  tarHeader.write('0000644\0', 100);
  tarHeader.write(data.length.toString(8).padStart(11, '0') + '\0', 124);
  tarHeader.fill(32, 148, 156);
  tarHeader[156] = 48;
  tarHeader.write(
    tarHeader
      .reduce((a, b) => a + b, 0)
      .toString(8)
      .padStart(6, '0') + '\0 ',
    148,
  );
  const tar = gzipSync(
    Buffer.concat([tarHeader, data, Buffer.alloc(((512 - (data.length % 512)) % 512) + 1024)]),
  );
  let encrypted, signature;
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const tableChecks = {
    70: /004,Dee,East,19/,
    109: /001,Aria/,
    110: /Changed.*amount,12,13/,
    136: /001,Aria/,
    144: /p_[\da-f]{24}/,
    155: /East,1,Below threshold/,
    159: /Statement only/,
    163: /West,2/,
    164: /A,\d{4}-\d{2}-\d{2},West/,
    176: /\[REDACTED\]/,
    179: /amount,Numeric/,
    180: /'=2\+2/,
  };
  for (const [rank, , label] of remainingData)
    await check(rank + ' ' + label + ' processes its input', async () => {
      await go(rank);
      if (Object.hasOwn(tableChecks, rank)) {
        await example();
        await run();
        const text = (await saved()).toString();
        assert.match(text, tableChecks[rank]);
        if (rank === 144) assert.ok(!/^A,/m.test(text));
        if (rank === 136) {
          assert.equal(text.split(/\r?\n/).length, 4);
          assert.match((await saved(1)).toString(), /002,Ben,East,10/);
        }
        if (rank === 163) assert.ok(!text.includes('East'));
        if (rank === 164) {
          const dates = text
            .split(/\r?\n/)
            .slice(1, 3)
            .map((row) => Date.parse(row.split(',')[1]));
          assert.equal(dates[1] - dates[0], 2 * 86400000);
        }
        if (rank === 70) {
          await field('mode').selectOption('join');
          await field('second').fill('id,city\n001,York\n999,Other');
          await run();
          assert.match((await saved()).toString(), /12,York/);
          assert.match((await saved(1)).toString(), /999/);
        }
        return;
      }
      if (rank === 111) {
        await example();
        await run();
        const z = unzipSync(await saved());
        assert.deepEqual(Object.keys(z), ['part-1.csv', 'part-2.csv']);
        assert.match(Buffer.from(z['part-2.csv']).toString(), /003,Cam/);
        return;
      }
      if (rank === 77 || rank === 105) {
        await field('file').setInputFiles(
          asFile(rank === 77 ? 'fixture.zip' : 'fixture.tar.gz', rank === 77 ? zip : tar),
        );
        await run();
        if (rank === 77) await page.locator('[data-entries] input').nth(1).uncheck();
        await page.locator('[data-extract]').click();
        assert.deepEqual(await saved(), data);
        const choices = page.locator('[data-entries] input');
        await choices.first().uncheck();
        assert.equal(await links.count(), 0);
        assert.equal(await page.locator('[data-result-support]').isVisible(), false);
        await page.locator('[data-extract]').click();
        assert.match(await status.innerText(), /Select at least one file/);
        assert.equal(await links.count(), 0);
        await choices.last().check();
        await page.locator('[data-extract]').click();
        assert.deepEqual(await saved(), rank === 77 ? Buffer.from('Two') : data);
        return;
      }
      if (rank === 122) {
        await field('files').setInputFiles([asFile('a.txt', data), asFile('b.txt', 'Two')]);
        await run();
        assert.deepEqual(Buffer.from(unzipSync(await saved())['a.txt']), data);
        return;
      }
      if (rank === 174) {
        await field('file').setInputFiles(asFile('files.zip', zip));
        await run();
        const rows = JSON.parse(await saved());
        assert.deepEqual(rows[0], { path: 'first.txt', bytes: data.length, sha256: sum });
        return;
      }
      if (rank === 102) {
        await field('file').setInputFiles(asFile('a.txt', data));
        await field('expected').fill(sum);
        await run();
        assert.equal(await status.innerText(), 'Checksums match.');
        assert.equal((await saved()).toString(), sum);
        return;
      }
      if (rank === 145 || rank === 146) {
        await field('file').setInputFiles(
          rank === 145 ? asFile('private.txt', data) : asFile('encrypted.qilivo', encrypted),
        );
        await field('password').fill('Correct demo passphrase 5');
        if (rank === 145) await field('confirm').fill('Correct demo passphrase 5');
        await run();
        if (rank === 145) {
          encrypted = await saved();
          assert.equal(encrypted.subarray(0, 8).toString(), 'QILIVO01');
          assert.ok(!encrypted.includes(data));
        } else {
          assert.deepEqual(await saved(), data);
          await field('password').fill('wrong');
          await run();
          assert.match(await status.innerText(), /authenticate/);
          assert.equal(await links.count(), 0);
        }
        return;
      }
      if (rank === 150 || rank === 165) {
        await field('file').setInputFiles(asFile('file.txt', data));
        await field('pem').fill(
          (rank === 150 ? privateKey : publicKey).export({
            type: rank === 150 ? 'pkcs8' : 'spki',
            format: 'pem',
          }),
        );
        if (rank === 165) await field('signature').setInputFiles(asFile('file.sig', signature));
        await run();
        if (rank === 150) {
          signature = await saved();
          assert.ok(verifyNode('sha256', data, { key: publicKey, dsaEncoding: 'ieee-p1363' }, signature));
        } else {
          assert.match(await status.innerText(), /Signature verified/);
          await field('file').setInputFiles(asFile('changed.txt', 'changed'));
          await run();
          assert.match(await status.innerText(), /mismatch/);
        }
        return;
      }
      if (rank === 186) {
        await field('url').fill(origin + '/about/');
        await run();
        const report = JSON.parse(await saved());
        assert.ok(report.results.some((r) => r.outcome === 'OK' && r.status === 200));
        assert.equal(report.results.filter((r) => r.outcome === 'Broken').length, 0);
        return;
      }
      await example();
      await run();
      const text = (await saved()).toString();
      if (rank === 106) {
        const e = JSON.parse(text).log.entries[0];
        assert.equal(e.request.url, 'https://example.org/');
        assert.ok(!text.includes('demo'));
        assert.equal(e.response.status, 200);
      } else if (rank === 167) {
        assert.ok(!text.includes('demo@'));
        assert.match(text, /Subject: Meeting\r\n\r\nMeeting at noon/);
      } else if (rank === 168) {
        assert.ok(!text.includes('Private meeting'));
        assert.match(text, /DTSTART:20261211T090000Z/);
        assert.match(text, /SUMMARY:Busy/);
      } else if (rank === 169) {
        assert.ok(!text.includes('EMAIL'));
        assert.match(text, /TEL:12345/);
      } else if (rank === 170) {
        const f = JSON.parse(text).features[0];
        assert.deepEqual(f.geometry.coordinates, [-0.12, 51.51]);
        assert.deepEqual(f.properties, {});
      } else if (rank === 171) {
        assert.match(text, /51\.51/);
        assert.equal((text.match(/<trkpt /g) || []).length, 1);
      } else throw new Error('Missing test for ' + rank);
    });
}
