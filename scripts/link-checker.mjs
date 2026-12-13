import { lookup } from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import ipaddr from 'ipaddr.js';
import { parse } from 'parse5';

const maxLinks = 32;
const maxJobs = 2;
let activeJobs = 0;
const isPublic = (address) => {
  let ip = ipaddr.parse(address);
  if (ip.kind() === 'ipv6' && ip.isIPv4MappedAddress()) ip = ip.toIPv4Address();
  return ip.range() === 'unicast';
};
export async function destination(url, selfOrigin, deadline, resolveHost = lookup) {
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password)
    throw new Error('Use an HTTP or HTTPS page without credentials.');
  if (url.origin === selfOrigin) return { address: '127.0.0.1', family: 4 };
  if (url.port && !['80', '443'].includes(url.port)) throw new Error('Use a standard public web port.');
  const name = url.hostname.replace(/^\[|\]$/g, '');
  if (ipaddr.isValid(name)) {
    if (!isPublic(name)) throw new Error('The address is outside the public web.');
    return { address: name, family: name.includes(':') ? 6 : 4 };
  }
  if (!name.includes('.')) throw new Error('Use a publicly resolvable site.');
  const remaining = Math.min(6000, deadline - Date.now());
  if (remaining <= 0) throw new Error('Time limit reached before resolving the host.');
  let timer;
  try {
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('Host lookup timed out.')), remaining);
    });
    const addresses = await Promise.race([resolveHost(name, { all: true, verbatim: true }), timeout]);
    if (!addresses.length || addresses.some((a) => !isPublic(a.address)))
      throw new Error('The address is outside the public web.');
    return addresses[0];
  } finally {
    clearTimeout(timer);
  }
}
async function readUrl(url, method, site, selfOrigin, timeoutAt, readHtml) {
  let redirects = 0;
  const seen = new Set();
  while (true) {
    if (url.origin !== site || url.username || url.password)
      return { code: 0, final: url.origin, detail: 'External redirect; not followed' };
    if (seen.has(url.href) || redirects > 4)
      return { code: 0, final: url.href, detail: 'Redirect loop or limit' };
    seen.add(url.href);
    const target = await destination(url, selfOrigin, timeoutAt);
    const timeout = Math.min(6000, timeoutAt - Date.now());
    if (timeout < 1) throw new Error('Time limit reached.');
    const result = await new Promise((resolve, reject) => {
      const library = url.protocol === 'https:' ? https : http;
      const req = library.request(
        url,
        {
          method,
          agent: false,
          family: target.family,
          lookup: (_name, options, callback) =>
            options?.all ? callback(null, [target]) : callback(null, target.address, target.family),
          headers: {
            'User-Agent': 'Qilivo-Link-Checker/1.0',
            'Accept-Encoding': 'identity',
            Accept: readHtml ? 'text/html' : '*/*',
          },
        },
        (res) => {
          const status = res.statusCode || 0;
          if (!readHtml || status < 200 || status >= 300) {
            resolve({ status, headers: res.headers, body: '' });
            res.destroy();
            return;
          }
          let size = 0;
          const chunks = [];
          res.on('data', (b) => {
            size += b.length;
            if (size > 1024 * 1024) {
              res.destroy();
              reject(new Error('HTML exceeds 1 MiB.'));
            } else chunks.push(b);
          });
          res.on('error', reject);
          res.on('end', () =>
            resolve({ status, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }),
          );
        },
      );
      const timer = setTimeout(() => req.destroy(new Error('Request timed out.')), timeout);
      req.on('close', () => clearTimeout(timer));
      req.on('error', reject);
      req.end();
    });
    if ([301, 302, 303, 307, 308].includes(result.status) && result.headers.location) {
      url = new URL(result.headers.location, url);
      url.hash = '';
      redirects++;
      continue;
    }
    return {
      ...result,
      code: result.status,
      final: url.href,
      detail: redirects ? redirects + ' redirect(s)' : '',
    };
  }
}
export async function checkLinks(input, selfOrigin) {
  if (activeJobs >= maxJobs)
    throw Object.assign(new Error('Two link checks are already running. Try again shortly.'), {
      statusCode: 429,
    });
  activeJobs++;
  try {
    return await inspectLinks(input, selfOrigin);
  } finally {
    activeJobs--;
  }
}
async function inspectLinks(input, selfOrigin) {
  const page = new URL(input);
  page.hash = '';
  const until = Date.now() + 45000;
  const first = await readUrl(page, 'GET', page.origin, selfOrigin, until, true);
  if (
    first.code < 200 ||
    first.code >= 300 ||
    !first.body ||
    !/text\/html|application\/xhtml/i.test(String(first.headers?.['content-type']))
  )
    throw new Error('Choose a reachable HTML page on the same site as its final address.');
  const doc = parse(first.body),
    links = new Set();
  let baseUrl = first.final,
    baseSeen = false;
  const hrefs = [];
  const pending = [doc];
  while (pending.length) {
    const n = pending.pop();
    const href = n.attrs?.find((a) => a.name === 'href')?.value;
    if (n.tagName === 'base' && href && !baseSeen) {
      baseSeen = true;
      try {
        baseUrl = new URL(href, first.final).href;
      } catch {}
    }
    if (n.tagName === 'a' && href) hrefs.push(href);
    if (n.childNodes) for (let i = n.childNodes.length - 1; i >= 0; i--) pending.push(n.childNodes[i]);
  }
  for (const href of hrefs) {
    try {
      const u = new URL(href, baseUrl);
      u.hash = '';
      if (u.origin === page.origin && !u.username && !u.password && !u.pathname.startsWith('/_local/'))
        links.add(u.href);
    } catch {}
  }
  const results = [];
  for (const url of [...links].slice(0, maxLinks)) {
    if (Date.now() >= until) {
      results.push({ url, status: null, outcome: 'Unchecked: time limit' });
      continue;
    }
    try {
      let r = await readUrl(new URL(url), 'HEAD', page.origin, selfOrigin, until, false);
      if (r.code === 405 || r.code === 501)
        r = await readUrl(new URL(url), 'GET', page.origin, selfOrigin, until, false);
      results.push({
        url,
        status: r.code || null,
        final: r.final,
        outcome:
          r.code === 404 || r.code === 410 ? 'Broken' : r.code >= 200 && r.code < 300 ? 'OK' : 'Review',
        note: r.detail,
      });
    } catch (e) {
      results.push({ url, status: null, outcome: 'Unconfirmed', note: e.message });
    }
  }
  return { page: first.final, uniqueSameSiteLinks: links.size, limit: maxLinks, results };
}
