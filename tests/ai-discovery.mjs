// Exercise the built release on disk. This test never contacts crawlers or submits URLs.
import assert from 'node:assert/strict';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'parse5';
import robotsParser from 'robots-parser';
import { locales, localizedPath } from '../src/data/locales.mjs';
import { tools, toolUrl } from '../src/data/tools.ts';
import { hubs } from '../src/data/navigation.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = resolve(root, process.argv[2] || 'dist');
const origin = new URL(process.env.SITE_URL || 'https://qilivo.com').origin;
const agents = ['OAI-SearchBot', 'Googlebot', 'Bingbot'];
const robots = robotsParser(origin + '/robots.txt', await readFile(join(dist, 'robots.txt'), 'utf8'));
const expected = new Map();
const counts = {pages:0, tools:0, indexable:0, notFound:0, office:0, remoteLinkChecks:0, browserProcessing:0};
const issues = [];
function check(ok, route, description) { if (!ok) issues.push({route, description}); }
const attr = (node, key) => node?.attrs?.find(a => a.name === key)?.value;
const hasClass = (node, cls) => (attr(node,'class') || '').split(/\s+/).includes(cls);
const normal = text => (text || '').replace(/\s+/gu, ' ').trim();
function descendants(node) {
  const nodes = [];
  function visit(item) {
    if (item.tagName) nodes.push(item);
    for (const child of item.childNodes || []) visit(child);
  }
  visit(node);
  return nodes;
}
function visible(node) {
  for (let n = node; n; n = n.parentNode) {
    if (attr(n,'hidden') !== undefined || attr(n,'aria-hidden') === 'true') return false;
    if (['script','style','template','head'].includes(n.tagName)) return false;
  }
  return true;
}
function content(node, onlyVisible = false) {
  if (!node || (onlyVisible && !visible(node))) return '';
  return node.nodeName === '#text' ? node.value : (node.childNodes || []).map(n => content(n,onlyVisible)).join('');
}
const toPath = path => '/' + path.split(sep).join('/').replace(/(^|\/)index\.html$/,'$1');
const resources = ['/', '/about/', '/support/', '/contact/', '/404.html', ...hubs.map(h => h.url)];
const dictionaries = new Map();
for (const lang of locales) {
  for (const path of resources) expected.set(localizedPath(path,lang), {lang, notFound:path === '/404.html'});
  for (const tool of tools) expected.set(localizedPath(toolUrl(tool),lang), {lang, tool});
  if (lang.slug !== 'en') dictionaries.set(lang.slug, JSON.parse(await readFile(join(root,'src/i18n/messages',lang.slug+'.json'),'utf8')));
}
for (const agent of agents) {
  for (const local of ['/_local/links','/_local/office/docx','/api/contact']) {
    check(robots.isAllowed(origin+local,agent) === false, local, agent+' can crawl a loopback helper path');
  }
}
check(robots.getSitemaps().includes(origin+'/sitemap.xml'), '/robots.txt', 'Missing sitemap declaration');
const files = await readdir(dist,{recursive:true,withFileTypes:true});
const actual = new Set();
for (const entry of files) {
  if (!entry.isFile() || !entry.name.endsWith('.html')) continue;
  const file = join(entry.parentPath, entry.name), path = toPath(relative(dist,file));
  actual.add(path); counts.pages++;
  const page = expected.get(path);
  if (!page) { check(false,path,'Unexpected HTML path'); continue; }
  const {lang,tool,notFound} = page;
  const nodes = descendants(parse(await readFile(file,'utf8'),{scriptingEnabled:false}));
  const node = tag => nodes.find(n => n.tagName === tag);
  const meta = name => nodes.filter(n => n.tagName === 'meta' && attr(n,'name')?.toLowerCase() === name);
  const title = nodes.find(n => n.tagName === 'title' && n.parentNode?.tagName === 'head');
  const headings = nodes.filter(n => n.tagName === 'h1' && visible(n));
  const heading = normal(content(headings[0], true));
  const descriptive = normal(attr(meta('description')[0],'content'));
  check(attr(node('html'),'lang') === lang.tag, path, 'Wrong HTML language');
  check(headings.length === 1 && heading && normal(content(title)) && descriptive, path, 'Missing static H1, title or description');
  const directives = agent => [...meta('robots'), ...meta(agent.toLowerCase())]
    .map(n => (attr(n,'content') || '').toLowerCase()).join(',').split(/[,\s]+/);
  if (notFound) {
    counts.notFound++;
    check(directives('robots').some(d => ['noindex','none'].includes(d)),path,'404 lacks noindex');
    continue;
  }
  counts.indexable++;
  const canonical = nodes.filter(n => n.tagName === 'link' && attr(n,'rel') === 'canonical');
  check(canonical.length === 1 && attr(canonical[0],'href') === origin+path,path,'Invalid canonical');
  for (const agent of agents) {
    check(robots.isAllowed(origin+path,agent) === true,path,agent+' cannot crawl page');
    check(!directives(agent).some(d => ['noindex','none','nosnippet','max-snippet:0'].includes(d)),path,agent+' page/snippet excluded');
  }
  const documents = [];
  for (const script of nodes.filter(n => n.tagName === 'script' && attr(n,'type') === 'application/ld+json')) {
    try {
      const data = JSON.parse(content(script));
      documents.push(...(Array.isArray(data) ? data : data['@graph'] || [data]));
    } catch { check(false,path,'Invalid JSON-LD'); }
  }
  // Qilivo has no first-party reviews or rating dataset to support such claims.
  check(!documents.some(doc => /"(?:aggregateRating|reviewRating|ratingCount|reviewCount)"\s*:/.test(JSON.stringify(doc))),
    path,'Unexpected review or rating markup');
  const applications = documents.filter(d => [].concat(d['@type'] || []).includes('WebApplication'));
  if (!tool) {
    check(!applications.length,path,'Directory page describes itself as an executable tool');
    continue;
  }
  counts.tools++;
  const lead = nodes.find(n => hasClass(n,'lead') && visible(n));
  const summary = normal(content(lead,true));
  const processing = nodes.find(n => hasClass(n,'privacy-line') && visible(n));
  const panel = nodes.find(n => hasClass(n,'tool-panel') && visible(n));
  check(Boolean(summary && processing && panel),path,'Missing visible task, processing statement or tool panel');
  const office = [147,148,151].includes(tool.rank), remote = tool.rank === 186;
  if (office) counts.office++; else if (remote) counts.remoteLinkChecks++; else counts.browserProcessing++;
  const key = office ? 'Uses LibreOffice on this computer.' : remote ? 'The local helper contacts the site you enter.' : 'Runs on your device.';
  const statement = lang.slug === 'en' ? key : dictionaries.get(lang.slug)[key];
  check(Boolean(statement && normal(content(processing,true)).includes(normal(statement))),path,'Processing disclosure differs from the operation');
  const app = applications[0] || {};
  check(applications.length === 1 && app['@context'] === 'https://schema.org',path,'Expected one WebApplication');
  check(app.url === origin+path && app.inLanguage === lang.tag && app.isAccessibleForFree === true,path,'WebApplication URL, language or access differs from the page');
  check(normal(app.name) === heading && normal(app.description) === summary,path,'WebApplication text differs from visible tool heading or purpose');
}
for (const path of expected.keys()) check(actual.has(path),path,'Missing generated page');
const report = {agents,languages:locales.map(lang => lang.tag),...counts,allowedPageChecks:counts.indexable*agents.length,issues};
await mkdir(join(root,'qa'),{recursive:true});
await writeFile(join(root,'qa/ai-discovery.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({...report,issues:issues.slice(0,12)},null,2));
assert.equal(issues.length,0,'See qa/ai-discovery.json');
