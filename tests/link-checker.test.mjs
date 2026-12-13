import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';
import { checkLinks, destination } from '../scripts/link-checker.mjs';

async function localSite(handler) {
  const server = createServer(handler);
  await new Promise((ok, fail) => server.once('error', fail).listen(0, '127.0.0.1', ok));
  return {
    origin: 'http://127.0.0.1:' + server.address().port,
    close: () =>
      new Promise((ok) => {
        server.close(ok);
        server.closeAllConnections();
      }),
  };
}
const html = (res, body) => res.writeHead(200, { 'Content-Type': 'text/html' }).end(body);

test('checks deduplicated same-site links and reports redirects, status and GET fallback', async () => {
  const calls = [];
  const site = await localSite((req, res) => {
    calls.push(req.method + ' ' + req.url);
    if (req.url === '/start') return res.writeHead(301, { Location: '/index' }).end();
    if (req.url === '/index')
      return html(
        res,
        '<base href="/pages/"><a href="ok">One</a><a href="ok#other">Again</a><a href="gone">Gone</a><a href="fallback">Fallback</a><a href="redirect">Redirect</a><a href="loop">Loop</a><a href="https://example.invalid/">External</a><a href="/_local/links">Helper</a>',
      );
    if (req.url === '/pages/gone') return res.writeHead(410).end();
    if (req.url === '/pages/fallback' && req.method === 'HEAD') return res.writeHead(405).end();
    if (req.url === '/pages/redirect')
      return res.writeHead(302, { Location: 'https://example.invalid/' }).end();
    if (req.url === '/pages/loop') return res.writeHead(302, { Location: '/pages/loop' }).end();
    res.writeHead(200).end();
  });
  try {
    const report = await checkLinks(site.origin + '/start', site.origin);
    assert.equal(report.page, site.origin + '/index');
    assert.equal(report.uniqueSameSiteLinks, 5);
    assert.deepEqual(
      report.results.map((r) => [r.status, r.outcome]),
      [
        [200, 'OK'],
        [410, 'Broken'],
        [200, 'OK'],
        [null, 'Review'],
        [null, 'Review'],
      ],
    );
    assert.match(report.results[3].note, /External redirect/);
    assert.match(report.results[4].note, /loop/);
    assert.equal(calls.filter((x) => x === 'HEAD /pages/ok').length, 1);
    assert.ok(calls.includes('GET /pages/fallback'));
    assert.ok(!calls.some((x) => x.includes('/_local')));
  } finally {
    await site.close();
  }
});

test('rejects non-HTML pages and HTML beyond the input limit', async () => {
  const site = await localSite((req, res) => {
    if (req.url === '/binary')
      res.writeHead(200, { 'Content-Type': 'application/octet-stream' }).end('binary');
    else html(res, 'x'.repeat(1024 * 1024 + 1));
  });
  try {
    await assert.rejects(checkLinks(site.origin + '/binary', site.origin), /reachable HTML/);
    await assert.rejects(checkLinks(site.origin + '/large', site.origin), /1 MiB/);
  } finally {
    await site.close();
  }
});

test('validates destination, refuses mixed address sets and bounds DNS waiting time', async () => {
  const self = 'http://127.0.0.1:4326',
    deadline = () => Date.now() + 1000;
  const noLookup = () => assert.fail('Did not expect a DNS lookup');
  for (const address of [
    'file:///input',
    'http://user:pass@example.org',
    'https://example.org:91',
    'http://localhost',
    'http://127.0.0.1',
    'http://[::1]',
  ]) {
    await assert.rejects(destination(new URL(address), self, deadline(), noLookup));
  }
  const url = new URL('https://test.example/'),
    a = { address: '1.1.1.1', family: 4 };
  assert.deepEqual(await destination(url, self, deadline(), async () => [a]), a);
  await assert.rejects(
    destination(url, self, deadline(), async () => [a, { address: '192.168.0.1', family: 4 }]),
    /outside the public web/,
  );
  await assert.rejects(destination(url, self, Date.now() - 1, noLookup), /Time limit/);
  await assert.rejects(
    destination(url, self, Date.now() + 30, () => new Promise(() => {})),
    /lookup timed out/,
  );
});

test('limits concurrent jobs and releases their slots when work finishes', async () => {
  const pending = [];
  let ready;
  const started = new Promise((ok) => {
    ready = ok;
  });
  const site = await localSite((_req, res) => {
    pending.push(res);
    if (pending.length === 2) ready();
    else if (pending.length > 2) html(res, '<p>Ready</p>');
  });
  try {
    const first = checkLinks(site.origin, site.origin),
      second = checkLinks(site.origin, site.origin);
    await started;
    await assert.rejects(checkLinks(site.origin, site.origin), { statusCode: 429 });
    for (const res of pending) html(res, '<p>Ready</p>');
    await Promise.all([first, second]);
    assert.equal((await checkLinks(site.origin, site.origin)).uniqueSameSiteLinks, 0);
  } finally {
    await site.close();
  }
});
