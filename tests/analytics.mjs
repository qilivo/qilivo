// Run after building: node tests/analytics.mjs. QA_DIST and QA_BROWSER are optional.
// Use the site's real origin and compiled resources, but never connect to it.
// Requests are answered from the build, intercepted as metrics, or blocked.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium, firefox, webkit } from 'playwright';
import { locales, localizedPath } from '../src/data/locales.mjs';

const dist = resolve(fileURLToPath(new URL('../', import.meta.url)), process.env.QA_DIST || 'dist');
const origin = 'https://qilivo.com';
const endpoint = '/api/metrics';
const counter = '/en/text/count/';
const cert = '/en/security/cert-view/';
const support = '/support/';
const marker = 'private-' + randomUUID();
const secret = '?q=' + marker + '#' + marker;
const eventNames = new Set(['pageview', 'tool-start', 'tool-success', 'tool-error', 'download',
  'copy', 'support-view', 'support-click', 'patreon', 'fourthwall']);
const sources = new Set(['google', 'bing', 'chatgpt', 'perplexity', 'claude', 'gemini',
  'producthunt','alternativeto','hackernews','github','other']);
const urls = new Set(Array.from(readFileSync(resolve(dist, 'sitemap.xml'), 'utf8')
  .matchAll(/<loc>https:\/\/qilivo\.com(\/[^<]*)<\/loc>/g), m => m[1]));
assert.ok(urls.has(counter) && urls.has(support), 'Build Qilivo before running this test');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.json': 'application/json', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.webp': 'image/webp', '.wasm': 'application/wasm' };

const engine = process.env.QA_BROWSER || 'chromium';
assert.ok(['chromium', 'firefox', 'webkit'].includes(engine));
const executablePath = engine === 'chromium' ? [process.env.CHROME_PATH, chromium.executablePath(),
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p => p && existsSync(p)) : undefined;
const browser = await ({ chromium, firefox, webkit }[engine]).launch({
  executablePath,
  // Defense in depth if a browser were to bypass an interception hook.
  proxy: { server: 'http://127.0.0.1:9' },
});

function checkMetric(request, headers, body) {
  assert.equal(request.method(), 'POST');
  assert.equal(request.url(), origin + endpoint);
  assert.equal(headers.referer, undefined, 'Metric must omit the referring URL');
  assert.equal(headers.cookie, undefined, 'Metric must not send cookies');
  assert.equal(headers.authorization, undefined);
  assert.match(headers['content-type'] || '', /^application\/json(?:;|$)/i);
  const row = JSON.parse(body.toString('utf8'));
  assert.deepEqual(Object.keys(row).sort(), Object.hasOwn(row, 'source') ?
    ['event', 'path', 'source'] : ['event', 'path']);
  assert.ok(eventNames.has(row.event), 'Unexpected event');
  assert.ok(urls.has(row.path), 'Expected an exact public path without input, search or fragment');
  if (Object.hasOwn(row, 'source')) {
    assert.equal(row.event, 'pageview');
    assert.ok(sources.has(row.source), 'Source must be a short allowlisted label');
  }
  return row;
}

async function scenario(label, work, {host = origin, failMetrics = false} = {}) {
  const context = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce',
    acceptDownloads: true, viewport: {width: 390, height: 844} });
  const failures = [], rows = [];
  await context.routeWebSocket('**/*', ws => { failures.push('Unexpected WebSocket'); ws.close(); });
  await context.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url());
    try {
      assert.equal(url.origin, host, 'Unexpected external request');
      const headers = await req.allHeaders();
      const body = req.postDataBuffer() || Buffer.alloc(0);
      // Only explicit test navigations below carry simulated private data in the URL.
      // Document.referrer is simulated with addInitScript, not a real external request.
      if (!req.isNavigationRequest()) assert.ok(!req.url().includes(marker), 'Private URL leaked');
      assert.ok(!JSON.stringify(headers).includes(marker) && !body.includes(marker),
        'Private data leaked into request headers or body');
      if (url.pathname === endpoint) {
        rows.push(checkMetric(req, headers, body));
        if (failMetrics) return await route.abort('failed');
        return await route.fulfill({status: 204});
      }
      assert.equal(req.method(), 'GET', 'Unexpected non-metric request');
      const missing = url.pathname === '/missing-' + marker + '/';
      const file = resolve(dist, missing ? '404.html' : '.' + url.pathname +
        (url.pathname.endsWith('/') ? 'index.html' : ''));
      assert.ok(file.startsWith(dist + sep) && existsSync(file), 'Unrecognized local asset ' + url.pathname);
      await route.fulfill({status: missing ? 404 : 200, path: file, contentType: types[extname(file)]});
    } catch (error) {
      failures.push(error.message);
      await route.abort().catch(() => {});
    }
  });
  const page = await context.newPage();
  page.setDefaultTimeout(9_000);
  page.on('pageerror', error => failures.push(error.message));
  const load = async path => {
    const response = await page.goto(host + path);
    assert.equal(response.status(), path.startsWith('/missing-') ? 404 : 200);
  };
  const count = (event, path) => rows.filter(r => r.event === event && r.path === path).length;
  const expectOnce = async (event, path) => {
    for (let n = 0; n < 75 && !count(event, path) && !failures.length; n++) await sleep(40);
    assert.deepEqual(failures, []);
    assert.equal(count(event, path), 1, 'Exactly one ' + event + ' expected on ' + path);
  };
  // Allow queued network events and IntersectionObserver callbacks to run.
  const settle = async () => {
    await page.waitForLoadState('networkidle');
    assert.deepEqual(failures, []);
    assert.deepEqual(await page.evaluate(async () => ({
      local: Object.keys(localStorage), session: Object.keys(sessionStorage),
      databases: (await indexedDB.databases()).map(db => db.name),
      caches: 'caches' in window ? await caches.keys() : [],
    })), {local: [], session: [], databases: [], caches: []}, 'Unexpected browser storage');
  };
  const useCounter = async () => {
    await load(counter + secret);
    await page.locator('#text-input').fill(marker + ' ' + marker + '@example.invalid');
    await page.locator('[data-run]').click();
    await page.locator('[data-text-result]').waitFor();
    assert.match(await page.locator('[data-output]').innerText(), /Words: [1-9]/);
  };
  try {
    await work({page, context, load, count, expectOnce, rows, settle, useCounter});
    await settle();
    assert.deepEqual(await context.cookies(), []);
    console.log('PASS', engine, label, '(' + rows.length + ' intercepted events)');
  } catch (error) {
    throw new Error(label + ': ' + (failures.join(', ') || error.message), {cause:error});
  } finally {
    await context.close();
  }
}

try {
  await scenario('Real results, support, private inputs and 404', async ({
    page, load, rows, count, expectOnce, settle, useCounter,
  }) => {
    await useCounter();
    for (const event of ['pageview', 'tool-start', 'tool-success']) await expectOnce(event, counter);
    assert.equal(count('tool-error', counter), 0);
    const [download] = await Promise.all([
      page.waitForEvent('download'), page.locator('[data-download]').click(),
    ]);
    assert.equal(download.suggestedFilename(), 'text-count.txt');
    await download.delete();
    await expectOnce('download', counter);
    const callout = page.locator('[data-result-support] a');
    await callout.scrollIntoViewIfNeeded();
    await expectOnce('support-view', counter);
    await settle();
    await callout.click();
    await page.waitForURL(origin + support);
    await expectOnce('support-click', counter);
    await expectOnce('pageview', support);
    // Let the site's click handlers observe a normal click, then cancel only the
    // external navigation. The route handler also fails closed if any URL escapes.
    await page.evaluate(() => window.addEventListener('click', e => {
      if (e.target.closest('[data-give-once],[data-give-monthly]')) e.preventDefault();
    }));
    for (const [selector, event] of [['[data-give-once]', 'fourthwall'], ['[data-give-monthly]', 'patreon']]) {
      await page.locator(selector).click();
      await expectOnce(event, support);
      assert.equal(page.url(), origin + support);
    }

    await load(cert + secret);
    await page.locator('#text-file').setInputFiles({
      name: marker + '.der', mimeType: 'application/pkix-cert', buffer: Buffer.from(marker),
    });
    await page.locator('[data-run]').click();
    await page.locator('[data-text-status]').filter({hasText:'Could not read'}).waitFor();
    await expectOnce('tool-error', cert);
    assert.equal(count('tool-success', cert), 0);
    await load('/contact/' + secret);
    await page.locator('#contact-email').fill(marker + '@example.invalid');
    await page.locator('#contact-message').fill(marker);
    await settle();
    assert.ok(rows.every(r => !Object.hasOwn(r, 'source')), 'No source for direct / internal traffic');
    const before404 = rows.length;
    await load('/missing-' + marker + '/');
    await settle();
    assert.equal(rows.length, before404, '404 pages must not produce a pageview');

    for (const event of ['pageview','tool-start','tool-success','download','support-view','support-click']) {
      assert.equal(count(event, counter), 1, 'No duplicates: ' + event);
    }
    const visited = rows.filter(r => r.event === 'pageview').map(r => r.path);
    assert.equal(visited.length, new Set(visited).size, 'Duplicate pageview');
    assert.ok(rows.every(r => visited.includes(r.path)), 'Event outside the tested pages');
  });

  await scenario('Localized pageviews and reloads have no identifier', async ({
    page, load, rows, expectOnce, settle,
  }) => {
    for (const locale of locales) {
      const path = localizedPath('/about/', locale);
      await load(path + secret);
      await expectOnce('pageview', path);
    }
    await page.reload();
    await settle();
    assert.equal(rows.length, locales.length + 1);
    assert.deepEqual(rows.at(-1), rows.at(-2));
    assert.ok(rows.every(r => r.event === 'pageview' && !('source' in r)));
  });

  await scenario('Launch referrers use only a fixed public label', async ({page, load, rows, expectOnce}) => {
    const checks = [
      ['www.producthunt.com','producthunt'], ['alternativeto.net','alternativeto'],
      ['news.ycombinator.com','hackernews'], ['github.com','github'],
      ['github.com.example.invalid','other'], ['private.example.invalid','other'],
      ['analytics.qilivo.com', undefined],
    ];
    const paths = locales.slice(0, checks.length).map(locale => localizedPath('/about/',locale));
    await page.addInitScript(table => {
      Object.defineProperty(document, 'referrer', { value: table[location.pathname] });
    }, Object.fromEntries(paths.map((path,i) => [path,'https://'+checks[i][0]+'/'+marker+secret])));
    for (const [i,path] of paths.entries()) {
      await load(path + secret);
      await expectOnce('pageview',path);
      assert.equal(rows.find(r=>r.path === path).source,checks[i][1]);
    }
  });

  await scenario('External source is reduced to a fixed label', async ({page, context, load, rows, expectOnce}) => {
    // Challenge credentials:omit on engines that honor it for intercepted requests.
    // Windows WebKit can attach synthetic same-site cookies even with omit.
    if (engine !== 'webkit') {
      await context.addCookies([{name:'unrelated', value:'ignored', url:origin}]);
    }
    await page.addInitScript(canary => Object.defineProperty(document, 'referrer', {
      value: 'https://www.google.com/search?q=' + canary,
    }), marker);
    await load(counter + secret);
    await expectOnce('pageview', counter);
    assert.equal(rows.find(r => r.event === 'pageview' && r.path === counter).source, 'google');
    await context.clearCookies({name:'unrelated'});
  });

  await scenario('Unavailable analytics never blocks local results', async ({useCounter, expectOnce}) => {
    await useCounter();
    await expectOnce('pageview', counter);
  }, {failMetrics:true});

  for (const host of ['http://127.0.0.1:4326', 'https://www.qilivo.com', 'http://qilivo.com']) {
    await scenario('No analytics on ' + host, async ({useCounter, rows, settle}) => {
      await useCounter();
      await settle();
      assert.deepEqual(rows, []);
    }, {host});
  }
} finally {
  await browser.close();
}

