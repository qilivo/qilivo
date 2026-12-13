import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { access, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import AxeBuilder from '@axe-core/playwright';
import { chromium, firefox, webkit } from 'playwright';
import { exampleJpeg, inspectJpeg } from '../src/lib/exif.mjs';
import { catalog } from '../src/data/catalog.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const browserName = process.env.QA_BROWSER || 'chromium';
assert.ok(['chromium', 'firefox', 'webkit'].includes(browserName), `Unsupported QA_BROWSER: ${browserName}`);
const out = browserName === 'chromium' ? join(root, 'qa') : join(root, 'qa', browserName);
const marker = 'QPRIV_7349_42';
const home = '/';
const about = '/about/';
const support = '/support/';
const viewer = '/en/metadata/photo-view/';
const remover = '/en/metadata/photo-remove/';
const json = '/en/structured-data/diff/';
const unit = '/en/calculators/unit/';
const missing = '/this-page-is-missing/';
const pages = new Map([[home,'home'], [about,'about'], [support,'support'], [viewer,'exif-viewer'], [remover,'exif-remover'], [json,'json-diff'], [unit,'unit-converter'], [missing,'404']]);
const archivePath = '/downloads/qilivo-source.tar.gz';
const checks = [];
const failures = [];
const report = { browser: '', geometries: 0, axeRuns: 0, axeIncomplete: {}, screenshots: [], checks, failures };
const network = [];
const serverRequests = [];
const blocked = [];
const leaks = new Set();
const pageErrors = new Set();
const brokenResponses = new Set();
const mime = {'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.webp':'image/webp','.woff2':'font/woff2','.gz':'application/gzip','.xml':'application/xml','.txt':'text/plain'};

async function check(name, fn) {
  try { await fn(); checks.push(name); }
  catch (err) { failures.push({name, message: String(err.message).slice(0, 1800)}); }
}

function scanForLeak(url, method, body, headers) {
  if (url.includes(marker) || body?.includes(marker) || JSON.stringify(headers).includes(marker)) {
    leaks.add(method + ' request contained the private test marker');
  }
}

await access(join(dist, archivePath.slice(1)));
await mkdir(out, {recursive: true});
const server = createServer(async (req, res) => {
  try {
    const parts = [];
    for await (const chunk of req) parts.push(chunk);
    scanForLeak(req.url, req.method, Buffer.concat(parts).toString(), req.headers);
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    serverRequests.push({method: req.method, path: pathname});
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
    let target = resolve(dist, '.' + pathname);
    if (relative(dist, target).split(sep)[0] === '..') { res.writeHead(403).end(); return; }
    let status = 200;
    try {
      if ((await stat(target)).isDirectory()) target = join(target, 'index.html');
      await access(target);
    } catch { status = 404; target = join(dist, '404.html'); }
    const data = await readFile(target);
    res.writeHead(status, {'Content-Type': mime[extname(target)] || 'application/octet-stream', 'Content-Length': data.length});
    res.end(req.method === 'HEAD' ? undefined : data);
  } catch { res.writeHead(500).end(); }
});
await new Promise((ok, fail) => server.once('error', fail).listen(0, '127.0.0.1', ok));
const origin = 'http://127.0.0.1:' + server.address().port;
const canonicalOrigin = new URL(process.env.SITE_URL || 'https://qilivo.com').origin;
const chromeCandidates = [
  process.env.CHROME_PATH,
  chromium.executablePath(),
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].filter(Boolean);
let browser;
try {
  if (browserName !== 'chromium') {
    const engine = browserName === 'webkit' ? webkit : firefox;
    browser = await engine.launch({headless: true});
    report.browser = (browserName === 'webkit' ? 'WebKit ' : 'Firefox ') + browser.version();
  } else {
    let executablePath;
    for (const candidate of chromeCandidates) {
      try { await access(candidate); executablePath = candidate; break; } catch { /* try the next browser */ }
    }
    browser = await chromium.launch({executablePath, headless: true});
    report.browser = 'Chromium ' + browser.version();
  }
  const context = await browser.newContext({viewport: {width: 1440, height: 900}, acceptDownloads: true, reducedMotion: 'reduce'});
  context.setDefaultTimeout(6000);
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (['http:', 'https:'].includes(url.protocol) && url.origin !== origin) {
      blocked.push(url.origin); await route.abort(); return;
    }
    await route.continue();
  });
  context.on('request', req => {
    scanForLeak(req.url(), req.method(), req.postData(), req.headers());
    if (/^https?:/.test(req.url())) network.push({method: req.method(), path: new URL(req.url()).pathname});
  });
  context.on('response', response => {
    const path = new URL(response.url()).pathname;
    if (response.status() >= 400 && !(response.status() === 404 && path === missing)) {
      brokenResponses.add(response.status() + ' ' + path);
    }
  });
  const page = await context.newPage();
  page.on('pageerror', err => pageErrors.add(err.message));
  const visit = async path => {
    const response = await page.goto(origin + path, {waitUntil: 'networkidle'});
    await page.evaluate(() => document.fonts.ready);
    return response;
  };
  async function screenshot(name, fullPage = true) {
    await page.screenshot({path: join(out, name + '.png'), fullPage, animations: 'disabled'});
    report.screenshots.push(name + '.png');
  }
  async function axe(name) {
    const result = await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22a','wcag22aa']).analyze();
    report.axeRuns++;
    for (const item of result.incomplete) {
      (report.axeIncomplete[item.id] ||= []).push(name);
    }
    const violations = result.violations.map(v => v.id + ': ' + v.nodes.slice(0, 3).map(n => n.target.join(' ')).join(', '));
    assert.deepEqual(violations, [], 'axe ' + name + ': ' + violations.join(' | '));
  }
  async function geometry() {
    report.geometries++;
    const errors = await page.evaluate(() => {
      const issues = new Set();
      const limit = 2;
      const viewport = document.documentElement.clientWidth;
      if (document.documentElement.scrollWidth > viewport + limit) issues.add('Page width ' + document.documentElement.scrollWidth + ' > ' + viewport);
      const candidates = document.querySelectorAll('h1,h2,h3,h1 em,p,dt,dd,label,textarea,input,select,output,button,main a,header nav a,footer nav a,.feature-caption span,[data-origin],[data-conversion-result]');
      for (const node of candidates) {
        if (!node.getClientRects().length || node.matches('.sr-only,.skip,[hidden]') || node.closest('[hidden]')) continue;
        const rect = node.getBoundingClientRect();
        if (!rect.width || !rect.height) continue;
        const who = node.tagName + ' ' + (node.textContent || node.id).trim().slice(0, 35);
        if (rect.right > viewport + limit || rect.left < -limit) issues.add('outside viewport: ' + who);
        if (node.matches('textarea,input,select')) continue; // Native controls manage the content within their viewport.
        for (const text of node.childNodes) {
          if (text.nodeType !== Node.TEXT_NODE || !text.textContent.trim()) continue;
          const range = document.createRange();
          range.selectNodeContents(text);
          const frame = node.closest('.hero-copy,.feature-caption,.tool-card,.tool-panel,.directory,.reading,header nav,footer nav') || node;
          const box = frame.getBoundingClientRect();
          for (const line of range.getClientRects()) {
            if (line.width && (line.left < box.left - limit || line.right > box.right + limit)) {
              issues.add('text outside ' + (frame.className || frame.tagName) + ': ' + who);
            }
            // Range boxes include font ascenders/descenders even when the ink fits.
            // Check vertical overflow only against an ancestor that actually clips.
            for (let ancestor = node; ancestor && ancestor !== document.body; ancestor = ancestor.parentElement) {
              if (!['hidden','clip'].includes(getComputedStyle(ancestor).overflowY)) continue;
              const clip = ancestor.getBoundingClientRect();
              if (line.top < clip.top - limit || line.bottom > clip.bottom + limit) issues.add('clipped line: ' + who);
            }
          }
        }
      }
      for (const host of document.querySelectorAll('.hero-copy,.tool-card,.tool-page,.reading,.directory,.jpeg-workspace,.json-diff')) {
        const children = [...host.children].filter(el => el.getClientRects().length && !el.matches('.sr-only,noscript,script,[hidden]'));
        for (let i = 1; i < children.length; i++) {
          const prior = children[i - 1].getBoundingClientRect();
          const current = children[i].getBoundingClientRect();
          const overlapWidth = Math.min(prior.right, current.right) - Math.max(prior.left, current.left);
          const overlapHeight = Math.min(prior.bottom, current.bottom) - Math.max(prior.top, current.top);
          if (overlapWidth > limit && overlapHeight > limit) issues.add('overlap in ' + host.className + ': ' + children[i - 1].tagName + ' / ' + children[i].tagName);
        }
      }
      for (const image of document.images) {
        if (!image.complete || !image.naturalWidth) issues.add('broken image: ' + image.getAttribute('src'));
      }
      return [...issues].slice(0, 12);
    });
    assert.deepEqual(errors, [], errors.join(' | '));
  }
  for (const [path, name] of pages) {
    await check(name + ' SEO and brand', async () => {
      const response = await visit(path);
      assert.equal(response.status(), path === missing ? 404 : 200);
      assert.equal(await page.locator('h1').count(), 1);
      assert.equal(await page.locator('html').getAttribute('lang'), 'en');
      assert.match(await page.title(), /Qilivo/);
      assert.doesNotMatch(await page.locator('body').innerText(), /Zelkit|PrivateTools/i);
      if (path === missing) assert.match(await page.locator('meta[name=robots]').getAttribute('content'), /noindex/);
      else assert.equal(await page.locator('link[rel=canonical]').getAttribute('href'), canonicalOrigin + path);
    });
    for (const width of [320, 375, 768, 1440]) {
      const label = name + ' ' + width;
      await page.setViewportSize({width, height: width < 600 ? 812 : 900});
      await visit(path);
      await check(label + ' geometry', geometry);
      if (width === 375 || width === 1440) await screenshot(name + (width === 375 ? '-mobile' : '-desktop'));
      if (width === 320 || width === 1440) await check(label + ' axe WCAG A/AA', () => axe(label));
      if (width !== 320 && width !== 1440) continue;
      await check(label + ' WCAG text spacing', async () => {
        const sheet = await page.addStyleTag({content: '*{line-height:1.5!important;letter-spacing:.12em!important;word-spacing:.16em!important}p{margin-bottom:2em!important}'});
        try { await geometry(); } finally { await sheet.evaluate(node => node.remove()); }
      });
      await check(label + ' 200% font size', async () => {
        await page.evaluate(() => {
          const nodes = [...document.querySelectorAll('html,body,body *')].filter(el => el instanceof HTMLElement);
          const sizes = nodes.map(el => parseFloat(getComputedStyle(el).fontSize));
          nodes.forEach((el, i) => el.style.setProperty('font-size', sizes[i] * 2 + 'px', 'important'));
        });
        await geometry();
        if (path === home && width === 320) await screenshot('home-320-text-200');
      });
    }
  }

  await page.setViewportSize({width: 1440, height: 900});
  await check('keyboard skip and all category filters', async () => {
    await visit(home);
    await page.keyboard.press('Tab');
    assert.equal(await page.locator(':focus').getAttribute('href'), '#main');
    await page.keyboard.press('Enter');
    assert.equal(await page.locator(':focus').getAttribute('id'), 'main');
    assert.equal(new URL(page.url()).hash, '#main');
    // Platform keyboard preferences determine whether intervening hero links are tab stops.
    // The entry points before the filters include search, the quick tools and the category index.
    for (let step = 0; step <= await page.locator('main a,main input,main button').count(); step++) {
      await page.keyboard.press('Tab');
      if (await page.locator(':focus').getAttribute('data-filter')) break;
    }
    assert.equal(await page.locator(':focus').getAttribute('data-filter'), 'All tools');
    const inventory = [[viewer,'Photos'],[remover,'Photos'],[json,'Developer'],[unit,'Calculators'], ...catalog.map(([,url,,group]) => [url,group])];
    const groups = [...new Set(inventory.map(item => item[1]))];
    const categories = [...groups.map(group => [group, inventory.filter(item => item[1] === group).map(item => item[0])]), ['All tools',inventory.slice(0,12).map(item => item[0])]];
    for (const [category, expected] of categories) {
      const button = page.getByRole('button', {name: category, exact: true});
      if (category === 'All tools') {
        for (const previous of ['All tools', ...groups.slice(0,-1)].reverse()) {
          await page.keyboard.press('Shift+Tab');
          assert.equal(await page.locator(':focus').getAttribute('data-filter'), previous);
        }
      } else {
        await page.keyboard.press('Tab');
      }
      assert.equal(await page.locator(':focus').getAttribute('data-filter'), category);
      await page.keyboard.press('Space');
      assert.equal(await button.getAttribute('aria-pressed'), 'true');
      const urls = await page.locator('.tool-card:visible').evaluateAll(cards => cards.map(link => link.getAttribute('href')));
      assert.deepEqual(urls, expected);
    }
    await page.locator('[data-show-all]').click();
    assert.deepEqual(await page.locator('.tool-card:visible').evaluateAll(cards => cards.map(link => link.getAttribute('href'))), inventory.map(item => item[0]));
    assert.equal(await page.locator(':focus').getAttribute('href'), inventory[12][0]);
    await page.locator('[data-search]').fill('flatten pdf');
    assert.equal(await page.locator('.tool-card:visible').count(), 1);
    assert.equal(await page.locator('.tool-card:visible').getAttribute('href'), '/en/pdf/flatten/');
    await page.locator('[data-search]').fill('not-a-tool-xyz');
    assert.equal(await page.locator('.tool-card:visible').count(), 0);
    assert.match(await page.locator('#filter-status').innerText(), /No matching/);
  });
  async function localOperation(label, run) {
    const startClient = network.length;
    const startServer = serverRequests.length;
    await run();
    await page.waitForLoadState('networkidle');
    assert.deepEqual(network.slice(startClient), [], label + ' made a browser network request');
    assert.deepEqual(serverRequests.slice(startServer), [], label + ' contacted the server');
  }
  await check('Unit Converter uses compatible units, updates immediately and swaps from the keyboard', async () => {
    await page.setViewportSize({width: 375, height: 812});
    await visit(unit);
    await localOperation('unit conversions', async () => {
      const category = page.locator('#unit-category');
      const value = page.locator('#unit-value');
      const from = page.locator('#unit-from');
      const to = page.locator('#unit-to');
      const result = page.locator('[data-conversion-result]');
      assert.equal(await result.innerText(), '1.609344 km');
      await value.fill('2');
      assert.equal(await result.innerText(), '3.218688 km');
      const swap = page.locator('[data-swap]');
      await swap.focus();
      await page.keyboard.press('Enter');
      assert.equal(await from.inputValue(), 'km');
      assert.equal(await to.inputValue(), 'mi');
      assert.equal(await value.inputValue(), '2');
      assert.match(await result.innerText(), /^1\.24274\d* mi$/);
      assert.equal(await swap.evaluate(el => el === document.activeElement), true);

      for (const [group, source, target, amount, expected] of [
        ['mass', 'lb', 'kg', '1', '0.45359237'],
        ['temperature', 'c', 'f', '-40', '-40'],
        ['area', 'ha', 'm2', '1', '10000'],
        ['volume', 'us-gal', 'l', '1', '3.785411784'],
        ['volume', 'imp-gal', 'l', '1', '4.54609'],
        ['time', 'h', 'min', '2', '120']
      ]) {
        await category.selectOption(group);
        assert.equal(await to.locator('option[value="mi"]').count(), 0);
        await from.selectOption(source);
        await to.selectOption(target);
        await value.fill(amount);
        const answer = (await result.innerText()).replaceAll(',', '');
        assert.equal(Number.parseFloat(answer), Number(expected), group + ' result: ' + answer);
      }
      await geometry();
    });
  });
  await check('Unit Converter clears stale results, announces errors and recovers without a request', async () => {
    await visit(unit);
    await localOperation('unit validation', async () => {
      const value = page.locator('#unit-value');
      const result = page.locator('[data-conversion-result]');
      const error = page.locator('#unit-error');
      await page.locator('#unit-category').selectOption('temperature');
      await page.locator('#unit-from').selectOption('c');
      await page.locator('#unit-to').selectOption('f');
      await value.fill('0');
      assert.equal(await result.innerText(), '32 °F');
      for (const invalid of ['-274', '', marker]) {
        await value.fill(invalid);
        assert.equal(await value.getAttribute('aria-invalid'), 'true');
        assert.ok(await error.isVisible() && (await error.innerText()).trim());
        assert.equal((await result.textContent()).trim(), '');
        assert.equal(await value.evaluate(el => el === document.activeElement), true);
      }
      await geometry();
      await axe('Unit conversion validation');
      await value.fill('100');
      assert.equal(await result.innerText(), '212 °F');
      assert.notEqual(await value.getAttribute('aria-invalid'), 'true');
      assert.ok(!await error.isVisible() || !(await error.innerText()).trim());
    });
  });
  await check('JSON invalid input, keyboard error recovery, example and worker privacy', async () => {
    await visit(json);
    await localOperation('JSON', async () => {
      const compare = page.getByRole('button', {name:'Compare JSON', exact:true});
      await compare.click();
      await page.locator('[data-errors]:visible').waitFor();
      assert.equal(await page.locator(':focus').getAttribute('data-errors'), '');
      assert.equal(await page.locator('textarea[aria-invalid=true]').count(), 2);
      await axe('JSON validation errors');
      await page.locator('[data-errors] a').first().focus();
      await page.keyboard.press('Enter');
      assert.equal(await page.locator(':focus').getAttribute('id'), 'json-original');
      await page.getByRole('button', {name:'Try an example'}).click();
      await page.getByText('2 differences found.', {exact:true}).waitFor();
      const key = 'test' + 'key'.repeat(60);
      const data = JSON.stringify({marker, note:'a'.repeat(33_000), [key]:'old'});
      await page.locator('#json-original').fill(data);
      await page.locator('#json-updated').fill(data.replace('"old"', JSON.stringify('new'.repeat(100))));
      await compare.click();
      await page.getByText('1 difference found.', {exact:true}).waitFor();
      assert.ok((await page.locator('[data-changes]').innerText()).includes('/' + key));
    });
    await page.setViewportSize({width:320,height:812});
    await geometry();
    await axe('JSON result');
  });

  async function assertInViewport(locator) {
    const bounds = await locator.boundingBox();
    assert.ok(bounds, 'Expected a visible element');
    const {width, height} = page.viewportSize();
    assert.ok(bounds.x >= -1 && bounds.x + bounds.width <= width + 1 &&
      bounds.y >= -1 && bounds.y + bounds.height <= height + 1,
      `Outside ${width} × ${height} viewport: ${JSON.stringify(bounds)}`);
  }
  async function assertFocusedResult(locator) {
    assert.equal(await locator.evaluate(el => el === document.activeElement), true, 'Expected focus on the result');
    await assertInViewport(locator);
  }
  await check('Mobile JSON example focuses its visible result and shows the first change', async () => {
    await page.setViewportSize({width: 375, height: 812});
    await visit(json);
    await localOperation('mobile JSON example', async () => {
      const example = page.getByRole('button', {name: 'Try an example'});
      assert.equal(await example.evaluate(el => Boolean(el.compareDocumentPosition(document.querySelector('#json-original')) & Node.DOCUMENT_POSITION_FOLLOWING)), true);
      await example.focus();
      await page.keyboard.press('Enter');
      const status = page.locator('[data-status]');
      await page.getByText('2 differences found.', {exact: true}).waitFor();
      await assertFocusedResult(status);
      await assertInViewport(page.locator('[data-changes] li').first().locator('strong'));
      await screenshot('updated-json-example-mobile', false);
    });
  });
  await check('Mobile JSON validation and matching inputs focus their visible summaries', async () => {
    await page.setViewportSize({width: 375, height: 812});
    await visit(json);
    await localOperation('mobile JSON error and match', async () => {
      const compare = page.getByRole('button', {name: 'Compare JSON', exact: true});
      await compare.click();
      const errors = page.locator('[data-errors]');
      await errors.waitFor({state: 'visible'});
      await assertFocusedResult(errors);
      await assertInViewport(errors.getByRole('link').first());
      await screenshot('updated-json-error-mobile', false);
      await page.locator('#json-original').fill('{"revision":2,"ok":true}');
      await page.locator('#json-updated').fill('{"ok":true,"revision":2}');
      await compare.click();
      await page.getByText('The JSON values match.', {exact: true}).waitFor();
      await assertFocusedResult(page.locator('[data-status]'));
      assert.equal(await errors.isVisible(), false);
      assert.equal(await page.locator('[data-result]').isVisible(), false);
      await screenshot('updated-json-match-mobile', false);
    });
  });
  await check('JSON distinguishes long shared prefixes and opens exact full values locally', async () => {
    await page.setViewportSize({width: 375, height: 812});
    await visit(json);
    const prefix = marker + '-sample-'.repeat(75);
    const original = prefix + '-FIRST';
    const updated = prefix + '-SECOND';
    await localOperation('long JSON values', async () => {
      await page.locator('#json-original').fill(JSON.stringify({label: original}));
      await page.locator('#json-updated').fill(JSON.stringify({label: updated}));
      await page.getByRole('button', {name: 'Compare JSON'}).click();
      await page.getByText('1 difference found.', {exact: true}).waitFor();
      const item = page.locator('[data-changes] li');
      assert.equal(await item.count(), 1);
      const values = item.locator('dd');
      assert.deepEqual(await item.locator('dt').allTextContents(), ['Before', 'After']);
      for (const [index, full, tail] of [[0, original, 'FIRST'], [1, updated, 'SECOND']]) {
        const value = values.nth(index);
        const preview = await value.locator('[data-preview]').innerText();
        assert.ok(preview.includes(tail) && preview.length < full.length, 'Preview must show the differing suffix');
        const details = value.locator('details[data-full-value]');
        assert.equal(await details.getAttribute('open'), null);
        const toggle = details.locator('summary');
        await toggle.focus();
        await page.keyboard.press('Enter');
        const expanded = details.locator('[data-full-text]');
        await details.locator('summary').filter({hasText: 'Hide full value'}).waitFor();
        await expanded.waitFor({state: 'visible'});
        assert.equal(await expanded.textContent(), JSON.stringify(full));
        await geometry();
        if (index === 0) await screenshot('updated-json-expanded-mobile');
        await page.keyboard.press('Enter');
        assert.equal(await details.getAttribute('open'), null);
      }
    });
  });

  const example = Buffer.from(exampleJpeg());
  // Add an XMP APP1 segment that must survive EXIF removal and be disclosed.
  const xmp = Buffer.from('http://ns.adobe.com/xap/1.0/\0<x:xmpmeta xmlns:x="adobe:ns:meta/"/>');
  const xmpHeader = Buffer.from([0xff, 0xe1, 0, 0]);
  xmpHeader.writeUInt16BE(xmp.length + 2, 2);
  const input = Buffer.concat([example.subarray(0, 2), xmpHeader, xmp, example.subarray(2)]);
  const camera = input.indexOf('Sample camera');
  assert.ok(camera >= 0 && marker.length === 'Sample camera'.length);
  input.write(marker, camera, 'ascii');
  const filename = marker + '-' + 'test'.repeat(32);
  const fixture = {name: filename + '.jpg', mimeType:'image/jpeg', buffer: input};
  const originalCount = inspectJpeg(input).blocks.length;
  assert.ok(originalCount > 0);
  async function checkVerifiedCopy() {
    const fields = page.locator('[data-fields]');
    const valueFor = label => fields.getByText(label, {exact: true}).locator('xpath=following-sibling::dd[1]');
    const save = page.getByRole('link', {name: 'Save JPEG copy'});
    await save.waitFor({state: 'visible'});
    assert.equal(await valueFor('EXIF blocks in original').innerText(), String(originalCount));
    assert.equal(await valueFor('EXIF blocks in verified copy').innerText(), '0');
    const notes = page.locator('[data-notes]');
    assert.equal(await notes.isVisible(), true);
    assert.match(await notes.innerText(), /XMP/);
    assert.match(await notes.innerText(), /location|GPS/i);
    const [download] = await Promise.all([page.waitForEvent('download'), save.click()]);
    assert.equal(download.suggestedFilename(), filename + '-without-exif.jpg');
    const bytes = await readFile(await download.path());
    assert.ok(bytes.length > 0 && bytes.length < input.length);
    assert.equal(bytes.includes(Buffer.from(marker)), false);
    assert.equal(bytes.includes(xmp), true);
    const inspected = inspectJpeg(bytes);
    assert.equal(inspected.blocks.length, 0);
    assert.ok(inspected.other.includes('XMP'));
    return {bytes, download};
  }
  await check('EXIF viewer reads private camera and GPS without network', async () => {
    await page.setViewportSize({width: 320, height: 812});
    await visit(viewer);
    await localOperation('EXIF viewer', async () => {
      await page.locator('[data-file]').setInputFiles(fixture);
      await page.getByText(marker, {exact:true}).waitFor();
      assert.match(await page.locator('[data-fields]').innerText(), /GPS coordinates/);
    });
    await geometry();
    await axe('EXIF viewer result');
  });
  await check('EXIF remover downloads a cleaned JPEG and viewer rechecks it', async () => {
    await visit(remover);
    let copy;
    await localOperation('EXIF remover', async () => {
      await page.locator('[data-file]').setInputFiles(fixture);
      copy = (await checkVerifiedCopy()).bytes;
    });
    await geometry();
    await axe('EXIF remover result');
    await screenshot('updated-exif-remover-verified-mobile');
    await visit(viewer);
    await localOperation('EXIF recheck', async () => {
      await page.locator('[data-file]').setInputFiles({...fixture, buffer: copy});
      await page.getByText('Photo checked. No EXIF blocks found.', {exact:true}).waitFor();
      assert.doesNotMatch(await page.locator('[data-fields]').innerText(), /GPS coordinates/);
    });
  });
  await check('EXIF viewer removes and downloads the inspected photo without a second selection', async () => {
    await page.setViewportSize({width: 375, height: 812});
    await visit(viewer);
    await localOperation('EXIF viewer direct removal', async () => {
      await page.locator('[data-file]').setInputFiles(fixture);
      await page.getByText(marker, {exact: true}).waitFor();
      const remove = page.getByRole('button', {name: 'Remove EXIF from this photo'});
      await remove.focus();
      await page.keyboard.press('Enter');
      const heading = page.getByRole('heading', {name: 'Verified JPEG copy'});
      await heading.waitFor();
      assert.equal(await heading.evaluate(el => el === document.activeElement), true);
      await checkVerifiedCopy();
      assert.equal(page.url(), origin + viewer);
      await geometry();
      await screenshot('updated-exif-viewer-verified-mobile');
      await page.getByRole('button', {name: 'Clear', exact: true}).click();
      assert.equal(await page.locator('[data-file]').inputValue(), '');
      assert.equal(await page.locator('[data-result]').isVisible(), false);
      assert.equal(await page.locator('[data-save]').getAttribute('href'), null);
    });
  });
  for (const path of [viewer, remover]) {
    await check(pages.get(path) + ' reopens the chosen disk file and identifies a mistakenly selected original', async () => {
      await page.setViewportSize({width: 375, height: 812});
      await visit(path);
      await localOperation('saved JPEG inspection', async () => {
        await page.locator('[data-file]').setInputFiles(fixture);
        if (path === viewer) await page.getByRole('button', {name: 'Remove EXIF from this photo'}).click();
        const {download} = await checkVerifiedCopy();
        // The browser owns this temporary downloads directory. Use a short name
        // to exercise a user-renamed copy and keep the path portable on Windows.
        const savedName = 'renamed-saved-copy.jpg';
        const savedPath = join(dirname(await download.path()), savedName);
        await download.saveAs(savedPath);
        const save = page.locator('[data-save]');
        const downloadUrl = await save.getAttribute('href');
        const button = page.getByRole('button', {name: 'Check the saved copy', exact: true});
        const report = page.locator('[data-saved-report]');
        const heading = report.locator('[data-saved-heading]');
        const fields = report.locator('[data-saved-fields]');
        const notes = report.locator('[data-saved-notes]');
        async function choose(file) {
          const [picker] = await Promise.all([page.waitForEvent('filechooser', {timeout:12000}), button.press('Enter')]);
          assert.equal(await picker.element().getAttribute('data-saved-file'), '');
          await picker.setFiles(file);
        }
        await choose(savedPath);
        await heading.filter({hasText: 'No EXIF blocks found'}).waitFor();
        assert.equal(await heading.evaluate(el => el === document.activeElement), true);
        assert.ok((await report.locator('[data-saved-name]').innerText()).includes(savedName));
        const count = fields.getByText('EXIF blocks in selected file', {exact: true}).locator('xpath=following-sibling::dd[1]');
        assert.equal(await count.innerText(), '0');
        assert.doesNotMatch(await fields.innerText(), /GPS coordinates/);
        assert.match(await notes.innerText(), /XMP/);
        await geometry();
        await axe('saved copy checked in ' + pages.get(path));
        await choose([]);
        assert.equal(await count.innerText(), '0');
        assert.equal(await save.getAttribute('href'), downloadUrl);
        await choose(fixture);
        await heading.filter({hasText: '1 EXIF block found'}).waitFor();
        assert.ok((await report.locator('[data-saved-name]').innerText()).includes(fixture.name));
        assert.equal(await count.innerText(), String(originalCount));
        assert.match(await fields.innerText(), /GPS coordinates/);
        assert.ok((await fields.innerText()).includes(marker));
        await choose({name: 'invalid.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(marker)});
        await heading.filter({hasText: 'Could not check this JPEG'}).waitFor();
        assert.equal((await fields.textContent()).trim(), '');
        assert.equal(await save.getAttribute('href'), downloadUrl);
        assert.equal(await button.isVisible(), true);
        await page.getByRole('button', {name: 'Clear', exact: true}).click();
        assert.equal(await report.isVisible(), false);
        assert.equal(await page.locator('[data-saved-file]').inputValue(), '');
      });
    });
  }
  await check('Clearing a photo during verification never restores its result or download', async () => {
    await visit(viewer);
    await localOperation('clear during JPEG verification', async () => {
      await page.locator('[data-file]').setInputFiles(fixture);
      await page.getByText(marker, {exact: true}).waitFor();
      // Hold the verified bytes until after Clear, independent of machine speed.
      await page.evaluate(() => {
        const read = Blob.prototype.arrayBuffer;
        Blob.prototype.arrayBuffer = async function () {
          Blob.prototype.arrayBuffer = read;
          const bytes = await read.call(this);
          await new Promise(resolve => { window.releaseJpegRead = resolve; });
          return bytes;
        };
      });
      await page.getByRole('button', {name: 'Remove EXIF from this photo'}).click();
      await page.waitForFunction(() => typeof window.releaseJpegRead === 'function');
      assert.equal(await page.locator('[data-save]').getAttribute('href'), null);
      await page.getByRole('button', {name: 'Clear', exact: true}).click();
      await page.evaluate(async () => {
        window.releaseJpegRead();
        await new Promise(resolve => requestAnimationFrame(resolve));
      });
      assert.equal(await page.locator('[data-status]').innerText(), 'Photo cleared.');
      assert.equal(await page.locator('[data-result]').isVisible(), false);
      assert.equal(await page.locator('[data-save]').getAttribute('href'), null);
    });
  });
  await check('A failed JPEG verification withholds the download and supports retry', async () => {
    await visit(viewer);
    await localOperation('retry JPEG verification', async () => {
      await page.locator('[data-file]').setInputFiles(fixture);
      await page.getByText(marker, {exact: true}).waitFor();
      // Model one unsuccessful local Blob read without altering the chosen file.
      await page.evaluate(() => {
        const read = Blob.prototype.arrayBuffer;
        Blob.prototype.arrayBuffer = async function () {
          Blob.prototype.arrayBuffer = read;
          throw new Error('Test JPEG read failure');
        };
      });
      await page.getByRole('button', {name: 'Remove EXIF from this photo'}).click();
      await page.getByText(/^Could not verify/).waitFor();
      assert.equal(await page.locator('[data-save]').isVisible(), false);
      assert.equal(await page.locator('[data-save]').getAttribute('href'), null);
      await page.getByRole('button', {name: 'Retry EXIF removal'}).click();
      await checkVerifiedCopy();
    });
  });
  await check('source download is a readable archive containing this project', async () => {
    await visit(about + '#source');
    const link = page.locator('#source a[download]');
    assert.equal(await link.getAttribute('href'), archivePath);
    const [download] = await Promise.all([page.waitForEvent('download'), link.click()]);
    assert.equal(download.suggestedFilename(), 'qilivo-source.tar.gz');
    const archive = gunzipSync(await readFile(await download.path()));
    const files = [];
    for (let offset = 0; offset + 512 <= archive.length && archive[offset];) {
      const name = archive.subarray(offset, offset + 100).toString().replace(/\0.*$/s,'');
      const size = parseInt(archive.subarray(offset + 124, offset + 136).toString().replace(/\0.*$/s,'').trim(), 8);
      assert.ok(Number.isFinite(size));
      files.push(name);
      offset += 512 + Math.ceil(size / 512) * 512;
    }
    for (const file of ['LICENSE','package.json','src/pages/index.astro','src/components/UnitConverter.astro','src/lib/unit-converter.ts']) {
      assert.ok(files.some(name => name === file || name.endsWith('/' + file)), file + ' missing in source archive');
    }
  });
  await check('network, marker, asset URLs and browser errors', () => {
    assert.deepEqual([...new Set(blocked)], [], 'external network destinations');
    assert.deepEqual([...leaks], [], 'marker exposure');
    assert.deepEqual([...brokenResponses], [], 'missing assets');
    assert.deepEqual([...pageErrors], [], 'page exceptions');
  });
  await context.close();
} catch (err) {
  failures.push({name: 'browser harness', message: String(err.stack || err).slice(0, 1800)});
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
  report.externalDestinations = [...new Set(blocked)];
  report.markerLeaks = [...leaks];
  await writeFile(join(out, 'browser-report.json'), JSON.stringify(report, null, 2) + '\n');
}
console.log(JSON.stringify({browser: report.browser, checksPassed: checks.length, failures, geometries:report.geometries, axeRuns:report.axeRuns, screenshots:report.screenshots.length}));
if (failures.length) process.exitCode = 1;
