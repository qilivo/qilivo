import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { access, readdir, readFile, mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, firefox, webkit } from 'playwright';
import { parse } from 'parse5';
import { strToU8, zipSync } from 'fflate';
import { Document, Packer, Paragraph } from 'docx';
import { PDFDocument } from 'pdf-lib';
import { createPreviewServer } from '../scripts/local-preview.mjs';
import { catalog } from '../src/data/catalog.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = resolve(root, process.env.QA_DIST || 'dist');
const engine = process.env.QA_BROWSER || 'chromium';
const marker = 'qilivo-private-' + randomUUID();
const pathnameFor = (rank) => catalog.find((row) => row[0] === rank)[1];
const report = {
  engine,
  checks: [],
  pages: 0,
  forms: 0,
  resourceReferences: 0,
  requests: 0,
  privateValuesInRequests: 0,
  externalRequests: 0,
  unexpectedPosts: 0,
  helperRequests: {},
  workerRequests: 0,
};
const external = new Set(),
  observedPosts = [],
  receivedBodies = new Map(),
  destinationRequests = [];
let browser;
const server = createPreviewServer(dist);
server.prependListener('request', (req) => {
  if (req.url.includes(marker) || JSON.stringify(req.headers).includes(marker))
    report.privateValuesInRequests++;
  if (req.method === 'POST' && req.url.startsWith('/_local/')) {
    // Observe bytes when the real helper reads them. WebKit's network inspector
    // omits a File-backed POST body; the receiving server sees it in all engines.
    const incoming = req[Symbol.asyncIterator].bind(req);
    req[Symbol.asyncIterator] = async function* () {
      const hash = createHash('sha256');
      for await (const chunk of { [Symbol.asyncIterator]: incoming }) {
        hash.update(chunk);
        yield chunk;
      }
      receivedBodies.set(req.url, hash.digest('hex'));
    };
  }
  if (req.headers['user-agent']?.startsWith('Qilivo-Link-Checker/')) {
    destinationRequests.push({ method: req.method, path: req.url, headers: req.headers });
  }
});
await new Promise((ok, fail) => server.once('error', fail).listen(0, '127.0.0.1', ok));
const origin = 'http://127.0.0.1:' + server.address().port;

async function check(label, fn) {
  await fn();
  report.checks.push(label);
  console.log(engine, label);
}
function descendants(root) {
  const work = [root],
    result = [];
  while (work.length) {
    const node = work.pop();
    if (node.tagName) result.push(node);
    if (node.childNodes) work.push(...node.childNodes);
  }
  return result;
}
const attr = (node, name) => node.attrs?.find((a) => a.name === name)?.value;
async function scanHtml() {
  const entries = await readdir(dist, { recursive: true });
  for (const name of entries.filter((n) => n.endsWith('.html'))) {
    const dom = descendants(parse(await readFile(join(dist, name), 'utf8')));
    const meta = dom.filter((n) => n.tagName === 'meta');
    const policies = meta.filter((n) => attr(n, 'http-equiv')?.toLowerCase() === 'content-security-policy');
    assert.ok(
      policies.some((n) => /(?:^|;)\s*form-action\s+'none'\s*(?:;|$)/i.test(attr(n, 'content'))),
      name + ' native form policy',
    );
    assert.ok(
      meta.some((n) => attr(n, 'name') === 'referrer' && attr(n, 'content') === 'no-referrer'),
      name + ' referrer policy',
    );
    report.pages++;
    for (const n of dom) {
      if (n.tagName === 'form') report.forms++;
      let urls = [];
      if (['script', 'img', 'iframe', 'audio', 'video', 'source', 'track', 'embed'].includes(n.tagName))
        urls.push(attr(n, 'src'));
      if (n.tagName === 'video') urls.push(attr(n, 'poster'));
      if (n.tagName === 'object') urls.push(attr(n, 'data'));
      if (
        n.tagName === 'link' &&
        (attr(n, 'rel') || '')
          .split(/\s+/)
          .some((r) =>
            [
              'stylesheet',
              'icon',
              'preload',
              'modulepreload',
              'preconnect',
              'dns-prefetch',
              'prefetch',
              'prerender',
              'manifest',
            ].includes(r),
          )
      )
        urls.push(attr(n, 'href'));
      for (const srcset of [attr(n, 'srcset'), attr(n, 'imagesrcset')].filter(Boolean)) {
        urls.push(...srcset.split(',').map((s) => s.trim().split(/\s+/)[0]));
      }
      for (const uri of urls.filter(Boolean)) {
        const target = new URL(uri, origin + '/');
        assert.ok(
          target.origin === origin || target.protocol === 'data:',
          name + ' references an external resource',
        );
        report.resourceReferences++;
      }
    }
  }
  assert.ok(report.pages >= 186 && report.forms > 0);
}
async function browserContext(options = {}) {
  const context = await browser.newContext({ acceptDownloads: true, ...options });
  await context.route('**/*', async (route) => {
    const r = route.request(),
      u = new URL(r.url());
    if (!['http:', 'https:'].includes(u.protocol)) return route.continue();
    report.requests++;
    if (u.origin !== origin) {
      external.add(u.origin);
      report.externalRequests++;
      return route.abort();
    }
    if (!['GET', 'HEAD'].includes(r.method())) {
      if (!['/_local/office/docx', '/_local/links'].includes(u.pathname) || r.method() !== 'POST') {
        report.unexpectedPosts++;
        return route.abort();
      }
      const body = r.postDataBuffer() || Buffer.alloc(0);
      if (u.pathname === '/_local/links' && body.includes(marker)) report.privateValuesInRequests++;
      observedPosts.push({ path: u.pathname, body, headers: await r.allHeaders() });
      report.helperRequests[u.pathname] = (report.helperRequests[u.pathname] || 0) + 1;
    }
    await route.continue();
  });
  await context.routeWebSocket('**/*', (socket) => {
    external.add('websocket');
    report.externalRequests++;
    socket.close();
  });
  return context;
}
async function storage(page) {
  return page.evaluate(async () => ({
    local: Object.fromEntries(Object.entries(localStorage)),
    session: Object.keys(sessionStorage),
    databases: (await indexedDB.databases()).map((d) => d.name),
    caches: await caches.keys(),
    registrations: (await navigator.serviceWorker.getRegistrations()).length,
  }));
}
function book() {
  const parts = {
    mimetype: 'application/epub+zip',
    'META-INF/container.xml':
      '<container><rootfiles><rootfile full-path="book.opf"/></rootfiles></container>',
    'book.opf':
      '<package><manifest><item id="c" href="chapter.xhtml"/></manifest><spine><itemref idref="c"/></spine></package>',
    'chapter.xhtml': '<html xmlns="http://www.w3.org/1999/xhtml"><body><p>' + marker + '</p></body></html>',
  };
  return Buffer.from(zipSync(Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, strToU8(v)]))));
}
async function launchBrowser() {
  if (engine !== 'chromium') {
    assert.ok(['firefox', 'webkit'].includes(engine), 'Unknown QA_BROWSER');
    return { firefox, webkit }[engine].launch();
  }
  for (const path of [
    process.env.CHROME_PATH,
    chromium.executablePath(),
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  ].filter(Boolean)) {
    try {
      await access(path);
    } catch {
      continue;
    }
    return chromium.launch({ executablePath: path });
  }
  return chromium.launch();
}
const emptyStorage = { local: {}, session: [], databases: [], caches: [], registrations: 0 };
try {
  await check(
    'All emitted HTML uses local resource references, suppresses referrers and blocks native form submissions',
    scanHtml,
  );
  browser = await launchBrowser();
  report.browserVersion = browser.version();
  const passive = await browserContext({ javaScriptEnabled: false });
  await check(
    'Submitting a QR form with JavaScript disabled keeps its input out of the URL and HTTP traffic',
    async () => {
      const page = await passive.newPage(),
        address = origin + pathnameFor(88);
      await page.goto(address);
      await page.locator('textarea[name="text"]').fill(marker);
      // A blocked browser navigation has no load event. Allow time for a native GET
      // to reach the loopback request observer if this protection regresses.
      await page.locator('button[type=submit]').click({ noWaitAfter: true });
      await new Promise((resolve) => setTimeout(resolve, 350));
      assert.equal(page.url(), address);
      assert.equal(report.privateValuesInRequests, 0);
    },
  );
  await passive.close();
  const context = await browserContext();
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  const workers = [];
  let testWord, testPdf;
  page.on('worker', (worker) => workers.push(worker.url()));
  const open = (rank) => page.goto(origin + pathnameFor(rank));
  const office = (k) => page.locator('[data-office="' + k + '"]');
  const action = () => page.locator('[data-office-run]').click();

  await check('Private Markdown renders and its remote illustration is never requested', async () => {
    await open(61);
    await office('source').fill('# ' + marker + '\n\n![Illustration](https://example.invalid/sample.png)');
    await action();
    await page.locator('[data-office-doc] h1').waitFor();
    assert.equal(await page.locator('[data-office-doc] h1').textContent(), marker);
    assert.equal(await page.locator('[data-office-doc] img').count(), 0);
    assert.deepEqual(await storage(page), emptyStorage);
  });
  await check(
    'EPUB stores only a book fingerprint and position after opt-in; turning it off removes them',
    async () => {
      await open(80);
      const bytes = book();
      await office('file').setInputFiles({
        name: marker + '.epub',
        mimeType: 'application/epub+zip',
        buffer: bytes,
      });
      assert.equal(await office('remember').isChecked(), false);
      await action();
      await page.locator('[data-office-doc] p').waitFor();
      assert.deepEqual(await storage(page), emptyStorage);
      await office('remember').check();
      const key = 'qilivo-epub-' + createHash('sha256').update(bytes).digest('hex');
      const state = await storage(page);
      assert.deepEqual(Object.keys(state.local), [key]);
      assert.deepEqual(JSON.parse(state.local[key]), { chapter: 0, offset: 0 });
      await office('remember').uncheck();
      assert.deepEqual(await storage(page), emptyStorage);
    },
  );
  await check(
    'Translation loads same-origin model assets, translates again offline in the same tab, and leaves no user storage',
    async () => {
      await open(184);
      const received = new Set();
      const response = (r) => {
        if (r.url().includes('/remaining-text-models/')) received.add(new URL(r.url()).pathname);
      };
      context.on('response', response);
      await page.locator('[data-key=input]').fill('Good morning.');
      await page.locator('[data-run]').click();
      await page.locator('[data-result]:visible').waitFor({ timeout: 180000 });
      context.off('response', response);
      assert.match(await page.locator('[data-output]').textContent(), /bonjour/i);
      assert.ok(
        [...received].some((p) => p.endsWith('.onnx')),
        'Observed same-origin model download',
      );
      assert.ok(
        workers.length &&
          workers.every(
            (url) => !url || url.startsWith(origin + '/') || url.startsWith('blob:' + origin + '/'),
          ),
      );
      await context.setOffline(true);
      try {
        await page.locator('[data-key=input]').fill('Thank you.');
        await page.locator('[data-run]').click();
        await page.locator('[data-output]').filter({ hasText: /merci/i }).waitFor({ timeout: 90000 });
      } finally {
        await context.setOffline(false);
      }
      assert.deepEqual(await storage(page), emptyStorage);
      report.workerRequests = received.size;
    },
  );
  await check(
    'Word conversion sends the exact test document only to the loopback helper after Convert',
    async () => {
      await open(148);
      const bytes = await Packer.toBuffer(
        new Document({ sections: [{ children: [new Paragraph(marker)] }] }),
      );
      testWord = bytes;
      await office('file').setInputFiles({
        name: marker + '.docx',
        mimeType: 'application/octet-stream',
        buffer: bytes,
      });
      assert.equal(observedPosts.length, 0);
      const response = page.waitForResponse((r) => new URL(r.url()).pathname === '/_local/office/docx', {
        timeout: 150000,
      });
      await action();
      const r = await response;
      assert.equal(r.status(), 200, 'Office smoke check requires local LibreOffice');
      assert.equal(r.headers()['cache-control'], 'no-store');
      testPdf = await r.body();
      assert.equal((await PDFDocument.load(testPdf)).getPageCount(), 1);
      assert.equal(
        receivedBodies.get('/_local/office/docx'),
        createHash('sha256').update(bytes).digest('hex'),
      );
    },
  );
  await check('Publication copies have neutral filenames for both Word and PDF inputs', async () => {
    for (const [ext, bytes, name] of [
      ['docx', testWord, 'release-copy.txt'],
      ['pdf', testPdf, 'release-copy.pdf'],
    ]) {
      await open(182);
      await office('file').setInputFiles({
        name: marker + '.' + ext,
        mimeType: 'application/octet-stream',
        buffer: bytes,
      });
      if (ext === 'docx') await office('terms').fill(marker);
      else await office('pages').fill('1');
      await action();
      const link = page.locator('[data-office-downloads] a').first();
      const [download] = await Promise.all([page.waitForEvent('download'), link.click()]);
      assert.equal(download.suggestedFilename(), name);
      const output = await readFile(await download.path());
      if (ext === 'docx') assert.equal(output.toString().trim(), '[redacted]');
      else assert.equal((await PDFDocument.load(output)).getPageCount(), 1);
    }
  });
  await check(
    'Link checker accepts only a public-style URL, omits fragments, and does not forward browser headers',
    async () => {
      await open(186);
      const url = page.locator('[data-field=url]'),
        run = page.locator('[data-process]');
      await url.fill('https://user:' + marker + '@example.invalid/');
      await run.click();
      await page.locator('[data-extra-status]').filter({ hasText: 'without sign-in credentials' }).waitFor();
      assert.equal(observedPosts.length, 1);
      await url.fill(origin + '/about/#' + marker);
      const response = page.waitForResponse((r) => new URL(r.url()).pathname === '/_local/links', {
        timeout: 60000,
      });
      await run.click();
      const r = await response;
      assert.equal(r.status(), 200);
      assert.equal(r.headers()['cache-control'], 'no-store');
      const result = await r.json();
      assert.ok(result.results.length > 0 && result.results.length <= 32);
      assert.equal(
        receivedBodies.get('/_local/links'),
        createHash('sha256')
          .update(origin + '/about/')
          .digest('hex'),
      );
      assert.ok(destinationRequests.length > 0);
      for (const { headers, path } of destinationRequests) {
        assert.equal(headers.cookie, undefined);
        assert.equal(headers.authorization, undefined);
        assert.equal(headers.referer, undefined);
        assert.ok(!path.includes(marker));
      }
    },
  );
  await check(
    'No browser cookies, unexpected POSTs, external connections, private canaries or uncaught errors',
    async () => {
      assert.deepEqual(await context.cookies(), []);
      assert.deepEqual(await storage(page), emptyStorage);
      assert.equal(report.privateValuesInRequests, 0);
      assert.equal(report.unexpectedPosts, 0);
      assert.deepEqual([...external], []);
      assert.deepEqual(errors, []);
      for (const post of observedPosts) {
        assert.equal(post.headers.origin, origin);
        assert.equal(post.headers['x-qilivo-local'], '1');
        assert.equal(post.headers.referer, undefined);
      }
    },
  );
  await context.close();
} finally {
  await browser?.close();
  await new Promise((ok) => server.close(ok));
}
const out = join(root, 'qa', ...(engine === 'chromium' ? [] : [engine]));
await mkdir(out, { recursive: true });
await writeFile(join(out, 'privacy-audit.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
