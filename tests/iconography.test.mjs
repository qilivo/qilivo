import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { createCanvas, Path2D } from '@napi-rs/canvas';
import { tools } from '../src/data/tools.ts';
import { iconPaths } from '../src/data/icon-paths.ts';
import { taskIcon, taskIcons } from '../src/data/task-icons.ts';

test('each catalogue task has an explicit pictogram independent of language', () => {
  const catalogueKeys = tools.map(tool => tool.category + '/' + tool.slug).sort();
  assert.deepEqual(Object.keys(taskIcons).sort(), catalogueKeys);
  for (const tool of tools) {
    assert.equal(tool.icon, taskIcon(tool.category, tool.slug));
    assert.ok(iconPaths[tool.icon]?.length, tool.name);
  }
});

test('opposite actions use different shapes and repeated actions use familiar ones', () => {
  const oppositeActions = [
    ['metadata/photo-view', 'metadata/photo-remove'],
    ['pdf/merge', 'pdf/split'],
    ['image/resize', 'image/crop'],
    ['image/resize', 'image/compress'],
    ['archives/zip', 'archives/unzip'],
    ['encryption/encrypt-file', 'encryption/decrypt-file'],
    ['qr-barcode/qr-generate', 'qr-barcode/qr-read'],
    ['qr-barcode/barcode', 'qr-barcode/qr-generate'],
    ['spreadsheets/xlsx-to-csv', 'spreadsheets/csv-to-xlsx'],
    ['passwords/generate', 'passwords/passphrase'],
    ['passwords/generate', 'passwords/strength'],
    ['encryption/sign-file', 'encryption/verify-signature'],
  ];
  for (const [a, b] of oppositeActions) assert.notDeepEqual(iconPaths[taskIcons[a]], iconPaths[taskIcons[b]], a + ' and ' + b);
  for (const [a, b] of [
    ['pdf/merge', 'audio/join'], ['pdf/split', 'spreadsheets/split'],
    ['pdf/compare', 'spreadsheets/compare'], ['pdf/redact', 'image/redact-screenshot'],
  ]) assert.equal(taskIcons[a], taskIcons[b], a + ' and ' + b);
});

test('all shapes remain within the 24-unit box with the same visible stroke used by cards', () => {
  const scale = 4, padding = 4 * scale, size = 24 * scale + 2 * padding;
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext('2d');
  ctx.translate(padding, padding);
  ctx.scale(scale, scale);
  ctx.lineWidth = 1.7;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const [name, paths] of Object.entries(iconPaths)) {
    ctx.clearRect(-4, -4, 32, 32);
    for (const path of paths) ctx.stroke(new Path2D(path));
    const pixels = ctx.getImageData(0, 0, size, size).data;
    let visible = 0;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (pixels[4 * (y * size + x) + 3] < 20) continue;
        visible++;
        assert.ok(x >= padding && x < size - padding && y >= padding && y < size - padding, name + ' is clipped');
      }
    }
    assert.ok(visible > 100, name + ' has too little visible ink');
  }
});

test('the glyph is decorative and each home card exposes a visible text name', async () => {
  const component = await readFile(new URL('../src/components/Icon.astro', import.meta.url), 'utf8');
  const home = await readFile(new URL('../src/pages/index.astro', import.meta.url), 'utf8');
  assert.match(component, /aria-hidden="true"/);
  assert.match(component, /focusable="false"/);
  assert.match(home, /<a class="tool-card"[^>]*aria-labelledby=\{'tool-name-' \+ tool.rank\}[^>]*aria-describedby=[^>]+>[\s\S]*?<h3 id=\{'tool-name-' \+ tool.rank\}>\{tool\.name\}<\/h3>[\s\S]*?<\/a>/);
});
