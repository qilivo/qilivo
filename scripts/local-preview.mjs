import http from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { dirname, extname, join, resolve, relative, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { checkLinks } from './link-checker.mjs';
import { locales } from '../src/data/locales.mjs';
const translatedPrefixes=new Set(locales.filter(locale=>locale.slug!=='en').map(locale=>locale.slug));
const dist = resolve(dirname(fileURLToPath(import.meta.url)), '../dist');
const mime = {
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.wasm': 'application/wasm',
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.json': 'application/json',
  '.xml': 'application/xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.gz': 'application/gzip',
};
export async function handleLocal(req, res) {
  const host = req.headers.host;
  const loopback = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
  if (
    !loopback ||
    !/^(127\.0\.0\.1|localhost|\[::1\]):\d+$/.test(host || '') ||
    req.headers.origin !== 'http://' + host ||
    req.headers['x-qilivo-local'] !== '1' ||
    req.method !== 'POST'
  ) {
    res.writeHead(403).end('Open the local Qilivo preview to use this feature.');
    return;
  }
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  try {
    const pathname = new URL(req.url, 'http://' + host).pathname;
    if (/^\/_local\/office\/(docx|xlsx|pptx)$/.test(pathname)) {
      const { handleOffice } = await import('./remaining-office-service.mjs');
      await handleOffice(req, res);
      return;
    }
    if (req.url !== '/_local/links') {
      res.writeHead(404).end();
      return;
    }
    let size = 0;
    const chunks = [];
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 4096) throw new Error('URL too long.');
      chunks.push(chunk);
    }
    const report = await checkLinks(Buffer.concat(chunks).toString('utf8'), 'http://' + host);
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(report));
  } catch (e) {
    if (!res.headersSent)
      res.writeHead(e.statusCode === 429 ? 429 : 400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(e.message || 'Unable to process this request.');
  }
}
export function createPreviewServer(staticRoot = dist) {
  return http.createServer(async (req, res) => {
    if (req.url.startsWith('/_local/')) {
      await handleLocal(req, res);
      return;
    }
    if (!['GET', 'HEAD'].includes(req.method)) {
      res.writeHead(405).end();
      return;
    }
    try {
      const uri = new URL(req.url, 'http://localhost');
      let path = resolve(staticRoot, '.' + decodeURIComponent(uri.pathname));
      if (relative(staticRoot, path).split(sep)[0] === '..') {
        res.writeHead(403).end();
        return;
      }
      const prefix=uri.pathname.split('/')[1];
      const errorPage=translatedPrefixes.has(prefix)?join(staticRoot,prefix,'404.html'):join(staticRoot,'404.html');
      let code = path===errorPage ? 404 : 200;
      try {
        if ((await stat(path)).isDirectory()) path = join(path, 'index.html');
        await stat(path);
      } catch {
        code = 404;
        try {await stat(errorPage);path=errorPage;} catch {path=join(staticRoot,'404.html');}
      }
      const info = await stat(path);
      res.writeHead(code, {
        'Content-Type': mime[extname(path)] || 'application/octet-stream',
        'Content-Length': info.size,
        'X-Content-Type-Options': 'nosniff',
      });
      if (req.method === 'HEAD') res.end();
      else
        createReadStream(path)
          .on('error', () => res.destroy())
          .pipe(res);
    } catch {
      res.writeHead(400).end();
    }
  });
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const arg = process.argv.indexOf('--port'),
    port = Number(arg >= 0 ? process.argv[arg + 1] : process.env.PORT || 4326);
  const server = createPreviewServer();
  server.listen(port, '127.0.0.1', () =>
    console.log('Qilivo local preview http://127.0.0.1:' + server.address().port + '/'),
  );
}
