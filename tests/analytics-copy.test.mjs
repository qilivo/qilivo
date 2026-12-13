import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {locales} from '../src/data/locales.mjs';

test('all site languages describe self-hosted analytics and distinguish the web server from Umami', async () => {
  const about = await readFile(new URL('../src/pages/about.astro', import.meta.url), 'utf8');
  const disclosure = about.match(/<p>([^<]*\bUmami\b[^<]*)<\/p>/u)?.[1];
  const hosting = about.match(/<p>([^<]*web server[^<]*)<\/p>/u)?.[1];
  assert.match(hosting, /uses your IP address to estimate your country and city/);
  assert.match(hosting, /temporary code that changes daily/);
  assert.match(hosting, /estimate daily visitor counts/);
  assert.match(disclosure, /Umami receives no visitor IP addresses/);
  assert.match(disclosure, /no analytics cookies or permanent visitor IDs/);
  assert.doesNotMatch(disclosure, /never links your activity across pages/);
  assert.doesNotMatch(about, /without analytics scripts|off by default|allow usage analytics/i);
  for (const {slug} of locales) {
    if (slug === 'en') continue;
    const file = new URL('../src/i18n/messages/' + slug + '.json', import.meta.url);
    const dict = JSON.parse(await readFile(file, 'utf8'));
    assert.match(dict[hosting], /IP|आईपी/, slug);
    assert.match(dict[disclosure], /Umami/, slug);
    assert.match(dict[disclosure], /IP|आईपी/, slug);
    assert.match(dict[disclosure], /URL/, slug);
    assert.ok(!Object.hasOwn(dict, 'Allow usage analytics'), slug);
    assert.notEqual(dict[disclosure], disclosure, slug);
  }
});
