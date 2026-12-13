import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createReadStream} from 'node:fs';
import {access, mkdir, stat, writeFile} from 'node:fs/promises';
import {dirname, extname, join, relative, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium, firefox, webkit} from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import {catalog} from '../src/data/catalog.ts';
import {handleLocal} from '../scripts/local-preview.mjs';
const root = resolve(dirname(fileURLToPath(import.meta.url)),'..');
const dist = join(root,'dist'), engine = process.env.QA_BROWSER || 'chromium';
const family = process.env.QA_FAMILY || 'all';
const out = join(root,'qa',...(engine === 'chromium' ? [] : [engine]));
const routes = ['/en/metadata/photo-view/','/en/metadata/photo-remove/','/en/structured-data/diff/','/en/calculators/unit/',...catalog.map(r => r[1])];
const passed = [], failed = [], blocked = new Set(), exceptions = new Set(), badResponses = new Set();
const reportFile = join(out,'catalog-' + family + '.json');
await mkdir(out,{recursive:true});
const types = {'.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.html':'text/html; charset=utf-8','.wasm':'application/wasm','.woff2':'font/woff2','.png':'image/png','.svg':'image/svg+xml','.jpg':'image/jpeg','.webp':'image/webp','.json':'application/json','.xml':'application/xml','.gz':'application/octet-stream'};
const server = createServer(async (req,res) => {
  try {
    if(req.url.startsWith('/_local/')) {await handleLocal(req,res);return;}
    if (!['GET','HEAD'].includes(req.method)) { res.writeHead(405).end(); return; }
    let path = resolve(dist,'.' + decodeURIComponent(new URL(req.url,'http://localhost').pathname));
    if (relative(dist,path).split(sep)[0] === '..') {res.writeHead(403).end(); return;}
    if ((await stat(path)).isDirectory()) path = join(path,'index.html');
    const size = (await stat(path)).size;
    res.writeHead(200,{'Content-Type':types[extname(path)] || 'application/octet-stream','Content-Length':size});
    if (req.method === 'HEAD') res.end(); else createReadStream(path).on('error',() => res.destroy()).pipe(res);
  } catch { res.writeHead(404).end('Missing'); }
});
await new Promise((ok,fail) => server.once('error',fail).listen(0,'127.0.0.1',ok));
const origin = 'http://127.0.0.1:' + server.address().port;
async function check(label, fn) {
  try { await fn(); passed.push(label); }
  catch (error) {const message = String(error.stack || error).slice(0,1700); failed.push({label,message}); console.log('FAIL',label,message);}
}
let browser;
try {
  const type = {chromium,firefox,webkit}[engine];
  assert.ok(type,'Unknown browser');
  let executablePath;
  if (engine === 'chromium') for (const candidate of [process.env.CHROME_PATH,chromium.executablePath(),'C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].filter(Boolean)) {
    try {await access(candidate);executablePath=candidate;break;} catch {}
  }
  browser = await type.launch({executablePath});
  const context = await browser.newContext({acceptDownloads:true,reducedMotion:'reduce',viewport:{width:1024,height:800}});
  context.setDefaultTimeout(12000);
  await context.route('**/*',async route => {
    const req = route.request(), url = new URL(req.url());
    const localAction=url.origin===origin && /^\/_local\/(?:office\/(?:docx|xlsx|pptx)|links)$/.test(url.pathname) && req.method()==='POST' && req.headers()['x-qilivo-local']==='1';
    if (/^https?:$/.test(url.protocol) && (url.origin !== origin || (!['GET','HEAD'].includes(req.method()) && !localAction))) {
      blocked.add(req.method() + ' ' + url.origin); await route.abort(); return;
    }
    await route.continue();
  });
  const page = await context.newPage();
  page.on('pageerror',e => exceptions.add(new URL(page.url()).pathname + ' ' + e.message));
  page.on('response',r => {if (r.status() >= 400) badResponses.add(r.status() + ' ' + r.url().replace(origin,''));});
  const families = {data:['./data-browser.mjs','testDataTools'],text:['./text-browser.mjs','testTextTools'],media:['./media-browser.mjs','testMediaTools'],pdf:['./pdf-browser.mjs','testPdfTools'],newdata:['./remaining-data-browser.mjs','testRemainingData'],newtext:['./remaining-text-browser.mjs','testRemainingText'],newmedia:['./remaining-media-browser.mjs','testRemainingMedia'],newoffice:['./remaining-office-browser.mjs','testRemainingOffice']};
  for (const [key,[module,fn]] of Object.entries(families)) {
    if (family !== 'all' && family !== key) continue;
    await (await import(module))[fn]({page,origin,root,check});
    console.log(engine,key+' complete,',passed.length,'passed,',failed.length,'failed so far');
  }
  if (family === 'all' || family === 'layout') {
    await page.setViewportSize({width:320,height:812});
    for (const [i,path] of routes.entries()) {
      if(i && i%60===0)console.log(engine,'layout',i,'of',routes.length);
      await check('Mobile layout and accessible form ' + (i+1) + ' ' + path,async () => {
        assert.equal((await page.goto(origin+path)).status(),200);
        assert.equal(await page.locator('h1').count(),1);
        const issues = await page.evaluate(() => {
          const issues = [], max = document.documentElement.clientWidth;
          if (document.documentElement.scrollWidth > max + 1) issues.push('page overflow');
          for (const el of document.querySelectorAll('main h1,main h2,main label,main button,main input,main select,main textarea')) {
            if (!el.checkVisibility?.() && !el.getClientRects().length) continue;
            const box=el.getBoundingClientRect();
            if (box.width && (box.right > max+1 || box.left < -1)) issues.push(el.tagName+' outside viewport');
          }
          return issues;
        });
        assert.deepEqual(issues,[]);
        const result = await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();
        assert.deepEqual(result.violations.map(v => [v.id,v.nodes.map(n => n.target)]),[]);
      });
    }
  }
  await check('Network destinations, missing assets and uncaught exceptions',async () => {
    assert.deepEqual([...blocked],[]);assert.deepEqual([...badResponses],[]);assert.deepEqual([...exceptions],[]);
  });
} catch (e) {failed.push({label:'Browser harness',message:String(e.stack||e)});}
finally {
  await browser?.close();
  await new Promise(ok => server.close(ok));
  await writeFile(reportFile,JSON.stringify({engine,family,passed,failed,blocked:[...blocked],badResponses:[...badResponses],exceptions:[...exceptions]},null,2));
}
console.log(engine,family,passed.length,'passed,',failed.length,'failed');
if (failed.length) process.exitCode=1;
