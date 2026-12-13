import assert from 'node:assert/strict';
import { unzipSync } from 'fflate';
import { Input, BufferSource, MP4, EncodedPacketSink } from 'mediabunny';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const routes = {
  5: 'image/resize',
  9: 'converters/svg-to-png',
  20: 'converters/png-to-jpg',
  21: 'image/compress',
  22: 'image/watermark',
  31: 'converters/avif-to-jpg',
  32: 'audio/join',
  34: 'design/palette',
  39: 'video/mute',
  45: 'converters/heic-to-jpg',
  48: 'converters/jpg-to-png',
  49: 'converters/png-to-webp',
  50: 'converters/webp-to-png',
  51: 'converters/png-to-svg',
  52: 'image/stitch',
  55: 'audio/silence',
  59: 'design/favicon',
};
async function videoDetails(data) {
  const input = new Input({ source: new BufferSource(data), formats: [MP4] });
  try {
    const video = await input.getPrimaryVideoTrack(),
      packets = [];
    for await (const packet of new EncodedPacketSink(video).packets()) packets.push(Buffer.from(packet.data));
    return { audio: (await input.getAudioTracks()).length, packets };
  } finally {
    input.dispose();
  }
}

export async function testMediaTools({ page, origin, root, check }) {
  for (const [raw, route] of Object.entries(routes)) {
    const rank = Number(raw);
    await check('Local media export: ' + route, async () => {
      await page.goto(origin + '/en/' + route + '/', { waitUntil: 'networkidle' });
      const suspicious = [];
      const watch = (req) => {
        const u = new URL(req.url());
        if (
          /^https?:$/.test(u.protocol) &&
          (u.origin !== origin || req.method() !== 'GET' || u.search || req.postData())
        )
          suspicious.push(req.method() + ' ' + u.href);
      };
      page.on('request', watch);
      try {
        const form = page.locator('[data-media-tool="' + rank + '"]');
        const status = form.locator('[data-media-status]');
        const run = form.locator('[data-media-run]');
        await form.locator('[data-media-example]').click();
        await page.waitForFunction(
          () =>
            /ready\.|silent intervals? found/.test(
              document.querySelector('[data-media-status]')?.textContent ?? '',
            ) ||
            Boolean(
              document.querySelector('[data-media-status]')?.textContent &&
              document.querySelector('[data-media-run]')?.disabled === false,
            ),
          undefined,
          { timeout: 45000 },
        );
        if (rank === 55) {
          assert.equal(await form.locator('[data-intervals] input').count(), 1, await status.innerText());
          await form.locator('[data-cut]').click();
        }
        const result = form.locator('.output-card a[download]').first();
        assert.ok((await status.innerText()).includes('ready') || rank === 55, await status.innerText());
        await result.waitFor({ timeout: 20000 });
        const artifact = async (link = result) =>
          Buffer.from(
            await link.evaluate(async (a) =>
              Array.from(new Uint8Array(await (await fetch(a.href)).arrayBuffer())),
            ),
          );
        const bytes = await artifact();
        assert.ok(bytes.length > 20);
        if (rank === 32 || rank === 55) {
          assert.equal(bytes.toString('ascii', 0, 4), 'RIFF');
          assert.equal(bytes.toString('ascii', 8, 12), 'WAVE');
          const duration = bytes.readUInt32LE(40) / bytes.readUInt32LE(28);
          assert.ok(Math.abs(duration - (rank === 32 ? 2 : 0.5)) < 0.03);
          if (rank === 32) {
            await form.locator('[name=fade]').fill('0.2');
            await run.click();
            await result.waitFor();
            const wav = await artifact();
            assert.ok(Math.abs(wav.readUInt32LE(40) / wav.readUInt32LE(28) - 1.8) < 0.01);
          } else {
            await form.locator('[data-intervals] input').uncheck();
            assert.equal(await result.count(), 0);
            await form.locator('[data-cut]').click();
            await result.waitFor();
            const unchanged = await artifact();
            assert.equal(unchanged.readUInt32LE(40) / unchanged.readUInt32LE(28), 1);
          }
        } else if (rank === 39) {
          const before = await videoDetails(await readFile(join(root, 'src/lib/media-samples/sample.mp4'))),
            after = await videoDetails(bytes);
          assert.equal(before.audio, 1);
          assert.equal(after.audio, 0);
          assert.ok(after.packets.length > 0);
          assert.deepEqual(after.packets, before.packets);
        } else if (rank === 34) {
          const { colors } = JSON.parse(bytes.toString());
          assert.deepEqual(colors, ['#476658', '#efa789']);
        } else if (rank === 59) {
          const icons = unzipSync(bytes);
          assert.equal(Object.keys(icons).length, 7);
          for (const size of [16, 32, 48, 180, 192, 512]) {
            const png = Buffer.from(icons['icon-' + size + '.png']);
            assert.equal(png.readUInt32BE(16), size);
            assert.equal(png.readUInt32BE(20), size);
          }
          const ico = Buffer.from(icons['favicon.ico']);
          assert.equal(ico.readUInt16LE(2), 1);
          assert.equal(ico.readUInt16LE(4), 3);
          assert.equal(
            ico.subarray(ico.readUInt32LE(18), ico.readUInt32LE(18) + 8).toString('hex'),
            '89504e470d0a1a0a',
          );
        } else if (rank === 51) {
          const vector = bytes.toString('utf8');
          assert.match(vector, /<path\b/i);
          assert.doesNotMatch(vector, /<image\b|data:image\//i);
        } else {
          if ([20, 21, 22, 31, 45, 52].includes(rank))
            assert.equal(bytes.subarray(0, 3).toString('hex'), 'ffd8ff');
          else if (rank === 49) {
            assert.equal(bytes.toString('ascii', 0, 4), 'RIFF');
            assert.equal(bytes.toString('ascii', 8, 12), 'WEBP');
          } else assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
          const image = await result.evaluate(async (a) => {
            const img = new Image();
            img.src = a.href;
            await img.decode();
            const c = document.createElement('canvas');
            c.width = img.width;
            c.height = img.height;
            const ctx = c.getContext('2d');
            ctx.drawImage(img, 0, 0);
            return {
              width: img.width,
              height: img.height,
              corner: [...ctx.getImageData(img.width - 1, img.height - 1, 1, 1).data],
            };
          });
          if ([5, 9].includes(rank)) assert.deepEqual([image.width, image.height], [512, 384]);
          else if (rank === 52) assert.deepEqual([image.width, image.height], [690, 256]);
          else assert.deepEqual([image.width, image.height], [64, 48]);
          if (rank === 20)
            assert.ok(
              image.corner.slice(0, 3).every((c) => c > 245),
              'transparent corner flattened onto white',
            );
          if (rank === 9) {
            await form
              .locator('[name=files]')
              .setInputFiles({
                name: 'external.svg',
                mimeType: 'image/svg+xml',
                buffer: Buffer.from(
                  '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><image href="https://example.invalid/private.png"/></svg>',
                ),
              });
            await run.click();
            await status.filter({ hasText: 'standalone SVG' }).waitFor();
            assert.equal(await result.count(), 0);
          }
          if ([5, 22, 48].includes(rank)) {
            const zip = await artifact(form.locator('a[download="qilivo-results.zip"]'));
            assert.equal(Object.keys(unzipSync(zip)).length, 2);
          }
          if (rank === 5) {
            await form.locator('[name=proportional]').uncheck();
            await form.locator('[name=width]').fill('16');
            await form.locator('[name=height]').fill('20');
            await run.click();
            await result.waitFor();
            const resized = await artifact();
            assert.equal(resized.readUInt32BE(16), 16);
            assert.equal(resized.readUInt32BE(20), 20);
          }
          if (rank === 21 || rank === 49) {
            const detail = form.locator('details').last();
            await detail.locator('summary').press('Enter');
            assert.ok(await detail.locator('.full-preview img').isVisible());
          }
        }
        assert.deepEqual(suspicious, []);
      } finally {
        page.off('request', watch);
      }
    });
  }
}
