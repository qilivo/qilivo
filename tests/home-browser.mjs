// Exercise the built home page with native keyboard, links, downloads and a no-JavaScript context.
import assert from 'node:assert/strict';
import {access, mkdir, writeFile} from 'node:fs/promises';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium, firefox, webkit} from 'playwright';
import {createPreviewServer} from '../scripts/local-preview.mjs';
import {hubs} from '../src/data/navigation.ts';
import {tools, toolUrl} from '../src/data/tools.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const engine = process.env.QA_BROWSER || 'chromium';
const server = createPreviewServer(resolve(root, process.argv[2] || 'dist'));
await new Promise((ok, fail) => server.once('error', fail).listen(0, '127.0.0.1', ok));
const origin = 'http://127.0.0.1:' + server.address().port;
const passed = [], blocked = [];
let browser;
try {
  let executablePath;
  if (engine === 'chromium') {
    for (const name of [process.env.CHROME_PATH, chromium.executablePath(), 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].filter(Boolean)) {
      try {await access(name); executablePath = name; break;} catch { /* try next candidate */ }
    }
  }
  browser = await ({chromium, firefox, webkit}[engine]).launch({executablePath});
  async function openContext(javaScriptEnabled) {
    const ctx = await browser.newContext({javaScriptEnabled, acceptDownloads:true});
    await ctx.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (['http:', 'https:'].includes(url.protocol) && url.origin !== origin) {
        blocked.push(url.origin);
        await route.abort();
      } else await route.continue();
    });
    return ctx;
  }
  const interactive = await openContext(true);
  const page = await interactive.newPage();
  page.setDefaultTimeout(9000);
  await page.goto(origin + '/');
  const input = page.locator('[data-search]');
  const first = page.locator('.tool-card:visible').first();
  assert.equal(await page.getByRole('link',{name:'EXIF Viewer',exact:true}).count(),1);
  assert.match(await first.getAttribute('aria-describedby'), /^tool-summary-1$/);
  await input.fill('word to pdf');
  const office = page.getByRole('link',{name:'Word to PDF',exact:true});
  assert.ok(await office.isVisible());
  assert.equal(await office.getAttribute('aria-describedby'),'local-148 tool-summary-148');
  assert.equal(await page.locator('#local-148').innerText(),'Local version only');
  const summary = page.locator('#tool-summary-148');
  await summary.scrollIntoViewIfNeeded();
  assert.ok(await summary.evaluate(p => {
    const box = p.getBoundingClientRect();
    const link = document.elementFromPoint(box.left + box.width/2, box.top + box.height/2)?.closest('a');
    return link === p.parentElement.querySelector('a') && !link.contains(p);
  }), 'The whole card must activate its link with the description outside its name');
  passed.push('Cards have concise accessible names, separate descriptions and local-only notices');
  await input.fill('flatten pdf');
  assert.ok(await input.evaluate(el => el === document.activeElement), 'Typing must keep the caret in search');
  await input.press('Enter');
  assert.equal(await first.getAttribute('href'), '/en/pdf/flatten/');
  assert.ok(await first.evaluate(el => el === document.activeElement), 'Submitting should focus the first match');
  await page.keyboard.press('Enter');
  await page.waitForURL(origin + '/en/pdf/flatten/');
  passed.push('Typing retains focus; Enter focuses a matching tool; Enter opens it');

  await page.goto(origin + '/');
  await input.fill('qilivo-no-match-fixture');
  await input.press('Enter');
  assert.equal(await page.locator('.tool-card:visible').count(), 0);
  assert.match(await page.locator('#filter-status').innerText(), /No matching tools/);
  const reset = page.locator('[data-reset]');
  assert.ok(await reset.evaluate(el => el === document.activeElement), 'No match should focus recovery');
  await page.keyboard.press('Enter');
  assert.ok(await input.evaluate(el => el === document.activeElement));
  assert.equal(await input.inputValue(), '');
  assert.equal(await page.locator('.tool-card:visible').count(), 12);
  assert.equal(await page.locator('[data-filter][aria-pressed=true]').getAttribute('data-filter'), 'All tools');
  passed.push('Empty results expose Clear; Enter resets category, query and focus');
  for (const [query, label] of [
    ['jpg to pdf','JPG to PDF'], ['pdf to jpg','PDF to JPG'], ['convert pdf to docx','PDF to Word'],
    ['photo compressor','Compress Image'], ['join pdf','Merge PDF'], ['create qr code','QR Code Generator']
  ]) {
    await input.fill(query);
    await input.press('Enter');
    assert.equal(await first.locator('h3').innerText(), label);
    assert.ok(await first.evaluate(el => el === document.activeElement));
  }
  await reset.click();
  assert.deepEqual(await page.locator('.tool-card h3').allTextContents(), tools.map(tool => tool.name));
  passed.push('Search ranks conversions and synonyms in keyboard order, then restores the catalogue');

  const examples = new Map([
    ['View photo metadata','/en/metadata/photo-view/'],
    ['Remove EXIF','/en/metadata/photo-remove/'],
    ['Compare JSON','/en/structured-data/diff/'],
  ]);
  for (const [label, path] of examples) {
    await page.goto(origin + '/');
    const entry = page.locator('.hero').getByRole('link', {name:label});
    assert.equal(await entry.getAttribute('href'), path);
    await entry.focus();
    await page.keyboard.press('Enter');
    await page.waitForURL(origin + path);
    assert.equal(await page.locator('h1').innerText(), tools.find(t=>toolUrl(t)===path).name);
  }
  passed.push('All three launch-brief entry points open the correct tools from the keyboard');

  await page.goto(origin + '/en/metadata/photo-remove/');
  const support = page.locator('[data-result-support]');
  assert.equal(await support.count(), 1);
  assert.equal(await support.isVisible(), false);
  await page.getByRole('button', {name:'Try an example'}).click();
  const save = page.getByRole('link',{name:'Save JPEG copy'});
  await save.waitFor();
  assert.equal(await support.isVisible(), false);
  const [download] = await Promise.all([page.waitForEvent('download'), save.click()]);
  assert.match(download.suggestedFilename(), /without-exif\.jpg$/);
  assert.equal(await support.isVisible(), true);
  assert.equal(await page.locator('a[href*="patreon.com"]').count(), 0);
  const supportLink = support.getByRole('link', {name:'Support Qilivo'});
  assert.equal(await supportLink.getAttribute('href'), '/support/');
  await supportLink.press('Enter');
  await page.waitForURL(origin + '/support/');
  assert.equal(await page.locator('h1').innerText(), 'Support Qilivo');
  passed.push('The JPEG download reveals the internal support page, reachable with the keyboard');

  const basic = await openContext(false);
  const html = await basic.newPage();
  await html.goto(origin + '/');
  assert.equal(await html.locator('[data-search-form]').isVisible(), false);
  await html.getByRole('link',{name:'Browse all tools',exact:true}).click();
  await html.waitForURL(origin + '/#tools');
  const all = await html.locator('.tool-card:visible').evaluateAll(nodes => nodes.map(n=>n.getAttribute('href')));
  assert.deepEqual(new Set(all), new Set(tools.map(toolUrl)));
  const hubLinks = await html.locator('#categories a:visible').evaluateAll(nodes => nodes.map(n=>n.getAttribute('href')));
  assert.deepEqual(new Set(hubLinks), new Set(hubs.map(h=>h.url)));
  await html.locator('#categories a[href="/en/pdf/"]').click();
  await html.waitForURL(origin + '/en/pdf/');
  await html.getByRole('link',{name:'Flatten PDF',exact:true}).click();
  await html.waitForURL(origin + '/en/pdf/flatten/');
  assert.match(await html.locator('body').innerText(), /Enable JavaScript to run this tool/);
  assert.ok(await html.locator('.tool-panel noscript p').isVisible());
  passed.push('Without JavaScript all 186 tools and 26 hubs remain navigable, with a clear tool requirement');
  assert.deepEqual(blocked, []);
  passed.push('No external request during home, navigation, or result download');
  console.log(engine, passed);
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise(ok => server.close(ok));
  await mkdir(resolve(root,'qa/site-review'),{recursive:true});
  await writeFile(resolve(root,'qa/site-review/home-'+engine+'.json'),JSON.stringify({engine, passed, blocked},null,2)+'\n');
}
