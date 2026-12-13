// Run after pnpm build. Reads rendered HTML without starting a browser or requesting external URLs.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile, readdir, mkdir, writeFile} from 'node:fs/promises';
import {dirname, relative, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parse} from 'parse5';
import robotParser from 'robots-parser';
import {SaxesParser} from 'saxes';
import {hubs, relatedTools} from '../src/data/navigation.ts';
import {tools, toolUrl, needsLocalHelper} from '../src/data/tools.ts';
import {toolSeoTitle} from '../src/data/seo-titles.ts';
import {locales, localizedPath, sitePages} from '../src/data/locales.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = resolve(root, process.argv[2] || 'dist');
const origin = new URL(process.env.SITE_URL || 'https://qilivo.com').origin;
const toolRegistry = new Map(), hubRegistry = new Map(), expectedPages = new Map(), dictionaries = new Map();
for (const locale of locales) {
  for (const tool of tools) toolRegistry.set(localizedPath(toolUrl(tool),locale),tool);
  for (const hub of hubs) hubRegistry.set(localizedPath(hub.url,locale),hub);
  for (const source of [...sitePages.map(p=>p.path),'/404.html',...hubs.map(h => h.url),...tools.map(toolUrl)])
    expectedPages.set(localizedPath(source,locale),{locale,source});
  if (locale.slug !== 'en') dictionaries.set(locale.slug,JSON.parse(await readFile(resolve(root,'src/i18n/messages',locale.slug+'.json'),'utf8')));
}
const files = new Set((await readdir(dist, {recursive:true, withFileTypes:true})).filter(entry => entry.isFile())
  .map(entry => relative(dist, resolve(entry.parentPath, entry.name)).split(sep).join('/')));
const output = new Map();
const issues = [];
const check = (condition, message) => { if (!condition) issues.push(message); };
const get = (node, attribute) => node?.attrs?.find(a => a.name === attribute)?.value;
const textOf = node => node?.nodeName === '#text' ? node.value : (node?.childNodes || []).map(textOf).join('');
function flatten(node, result = []) {
  if (node.tagName) result.push(node);
  for (const child of node.childNodes || []) flatten(child, result);
  return result;
}
const hrefs = nodes => nodes.filter(n => n.tagName === 'a' && get(n, 'href')).map(n => get(n, 'href'));
const titles = new Map(), descriptions = new Map();
const socialCardPaths = new Set(), socialCardDigests = new Set();
for (const file of files) {
  if (!file.endsWith('.html')) continue;
  const path = '/' + file.replace(/(^|\/)index\.html$/, '$1');
  check(expectedPages.has(path), path + ' unexpected HTML route');
  if (!expectedPages.has(path)) continue;
  const {locale,source} = expectedPages.get(path);
  const copy = key => locale.slug === 'en' ? key : dictionaries.get(locale.slug)[key];
  const nodes = flatten(parse(await readFile(resolve(dist, file), 'utf8'),{scriptingEnabled:false}));
  const tag = name => nodes.filter(n => n.tagName === name);
  for (const field of tag('input')) {
    // Boolean HTML attributes are enabled by presence, including the literal "false".
    for (const attr of ['multiple','required','disabled','checked','readonly','webkitdirectory'])
      check(get(field,attr)!=='false',path+' field has '+attr+'="false"');
  }
  const meta = name => tag('meta').filter(n => get(n, 'name') === name).map(n => get(n, 'content'));
  const prop = name => tag('meta').filter(n => get(n, 'property') === name).map(n => get(n, 'content'));
  const titleTags = tag('title'), headings = tag('h1'), html = tag('html');
  // Decorative SVGs can also have a title. Only the HTML document head names the page.
  const docTitle = titleTags.filter(n => n.parentNode?.tagName === 'head');
  const title = textOf(docTitle[0]).trim(), h1 = textOf(headings[0]).trim();
  const desc = (meta('description')[0] || '').trim();
  const indexable = !meta('robots').some(x => /(?:^|[,\s])(?:noindex|none)(?:$|[,\s])/i.test(x));
  const canon = tag('link').filter(n => get(n,'rel')?.split(/\s+/).includes('canonical')).map(n => get(n,'href'));
  check(html.length === 1 && get(html[0], 'lang') === locale.tag, path + ' missing correct document language');
  check(docTitle.length === 1 && title.length > 0, path + ' missing or duplicate title');
  check(headings.length === 1 && h1.length > 0, path + ' missing or duplicate h1');
  check(meta('description').length === 1 && desc, path + ' missing or duplicate description');
  check(prop('og:title')[0] === title && prop('og:description')[0] === desc, path + ' mismatched Open Graph text');
  if (indexable) {
    check(canon.length === 1 && canon[0] === origin + path, path + ' canonical mismatch');
    const titleKey = locale.tag+'|'+title, descKey = locale.tag+'|'+desc;
    check(!titles.has(titleKey), path + ' duplicates title on ' + titles.get(titleKey));
    check(!descriptions.has(descKey), path + ' duplicates description on ' + descriptions.get(descKey));
    titles.set(titleKey,path);
    descriptions.set(descKey,path);
    const expectedImage = '/share-cards/' + (path === '/' ? 'home' : path.slice(1,-1)) + '.png';
    check(prop('og:url').length === 1 && prop('og:url')[0] === canon[0], path + ' Open Graph URL mismatch');
    check(prop('og:image').length === 1 && prop('og:image')[0] === origin + expectedImage, path + ' wrong social image');
    check(prop('og:image:alt')[0]?.trim() && prop('og:image:width')[0] === '1200' && prop('og:image:height')[0] === '630', path + ' incomplete image metadata');
    const imageFile = expectedImage.slice(1);
    check(files.has(imageFile), path + ' missing social card');
    if (files.has(imageFile)) {
      const bytes = await readFile(resolve(dist,imageFile));
      check(bytes.length > 32 && bytes.subarray(0,8).toString('hex') === '89504e470d0a1a0a' &&
        bytes.subarray(12,16).toString() === 'IHDR' && bytes.readUInt32BE(16) === 1200 && bytes.readUInt32BE(20) === 630,
        path + ' invalid social card PNG or dimensions');
      const digest = createHash('sha256').update(bytes).digest('hex');
      check(!socialCardDigests.has(digest), path + ' social card duplicates another page');
      socialCardPaths.add(expectedImage);
      socialCardDigests.add(digest);
    }
  }
  if (source === '/404.html') check(!indexable && !canon.length, path + ' indexable error page');
  const contact = nodes.find(n=>n.tagName==='footer');
  const contactLink = contact && flatten(contact).find(n=>n.tagName==='a'&&get(n,'href')===localizedPath('/contact/',locale));
  check(contactLink && textOf(contactLink).trim()===copy('Contact'),path+' missing localized contact link');
  if(source==='/contact/') check(indexable && h1===copy('Contact Qilivo') && tag('form').length===1,path+' missing contact page');
  if (source === '/support/') {
    check(indexable, path + ' missing from the indexable support pages');
    check(h1 === copy('Support Qilivo'), path + ' incorrect support page heading');
  } else {
    const supportPath = localizedPath('/support/',locale);
    for (const region of ['header','footer']) {
      const container = tag(region)[0];
      check(container && hrefs(flatten(container)).includes(supportPath),path + ' missing localized support link in ' + region);
    }
  }
  const ids = nodes.map(n => get(n, 'id')).filter(Boolean);
  check(ids.length === new Set(ids).size, path + ' duplicate id');
  const elementsById = new Map(nodes.filter(n => get(n,'id')).map(n => [get(n,'id'),n]));
  const referencedText = (node, attribute) => (get(node,attribute) || '').split(/\s+/).filter(Boolean).map(id => {
    check(elementsById.has(id), path + ' missing ' + attribute + ' reference ' + id);
    return textOf(elementsById.get(id)).trim();
  }).join(' ');
  for (const a of tag('a')) {
    const href = get(a,'href');
    if (!href) continue; // File results acquire a blob URL after processing.
    const label = (referencedText(a,'aria-labelledby') || get(a,'aria-label') || textOf(a)).trim();
    const summary = referencedText(a,'aria-describedby');
    check(label && !/(?:&(?:amp|lt|gt|quot|nbsp);|�|PrivateTools|Zelkit)/i.test(label), path + ' invalid link label for ' + href);
    if (get(a,'hreflang')) continue;
    if (get(a.parentNode,'class')?.split(/\s+/).includes('hub-jump'))
      check(label === textOf(elementsById.get(href.slice(1))).trim(), path + ' incorrect section link label ' + href);
    const destination = toolRegistry.get(href) || hubRegistry.get(href);
    if (!destination) continue;
    const card = get(a,'class')?.split(/\s+/).includes('tool-card');
    const shortcut = source === '/' && !card && toolRegistry.has(href);
    const name = shortcut ? {1:'View photo metadata',2:'Remove EXIF',3:'Compare JSON'}[destination.rank] : destination.name;
    check(name && label === copy(name), path + ' wrong link name for ' + href + ' (' + label + ')');
    if (card) {
      check(label === textOf(flatten(a).find(n=>n.tagName==='h3')).trim(), path + ' visible and accessible link names differ for ' + href);
      check(summary.endsWith(copy(destination.description)), path + ' missing card summary for ' + href);
    }
    if (source !== '/about/' && toolRegistry.has(href) && needsLocalHelper(destination))
      check(summary.includes(copy('Local version only')), path + ' missing local-only qualification for ' + href);
  }
  const near = nodes.find(n => n.tagName === 'section' && get(n,'class')?.split(/\s+/).includes('related'));
  const nearby = near ? hrefs(flatten(near)) : [];
  const anchors = hrefs(nodes);
  const tool = toolRegistry.get(path), hub = hubRegistry.get(path);
  if (tool) {
    check(title === copy(toolSeoTitle(source)), path + ' title disagrees with researched title');
    check(h1 === copy(tool.name), path + ' H1 disagrees with tool');
    check(desc === copy(tool.description), path + ' meta description differs from tool directory');
    const expected = relatedTools(tool).map(t => localizedPath(toolUrl(t),locale));
    check(JSON.stringify(expected) === JSON.stringify(nearby), path + ' related tools differ from registry');
    check(indexable, path + ' registered tool is noindex');
  }
  if (hub) {
    check(title === copy(hub.name + ' | Qilivo') && h1 === copy(hub.name) && desc === copy(hub.description), path + ' hub metadata mismatch');
    check(indexable, path + ' eligible hub is noindex');
    const sectionLinks = [];
    for (const section of hub.sections) {
      const node = nodes.find(n => n.tagName === 'h2' && textOf(n) === copy(section.name));
      const children = node ? flatten(node.parentNode) : [];
      check(node && get(node,'id'), path + ' missing section ' + section.name);
      const actual = hrefs(children), expected = section.tools.map(t => localizedPath(toolUrl(t),locale));
      check(JSON.stringify(actual) === JSON.stringify(expected), path + ' incomplete section ' + section.name);
      sectionLinks.push(...actual);
    }
    check(new Set(sectionLinks).size === sectionLinks.length, path + ' repeated tools');
    check(nearby.length === hub.neighbors.length && hub.neighbors.every(s => nearby.includes(localizedPath('/en/'+s+'/',locale))), path + ' incorrect neighboring hubs');
  }
  if (tool || hub) {
    const category = tool ? localizedPath('/en/' + tool.category + '/',locale) : null;
    const breadcrumb = nodes.find(n => n.tagName === 'nav' && get(n,'aria-label') === copy('Breadcrumb'));
    const items = [origin + localizedPath('/',locale), ...(category ? [origin + category] : []), origin + path];
    check(breadcrumb && (!category || hrefs(flatten(breadcrumb)).includes(category)), path + ' missing parent breadcrumb');
    const structured = tag('script').filter(n => get(n, 'type') === 'application/ld+json').map(n => JSON.parse(textOf(n)));
    const list = structured.find(item => item['@type'] === 'BreadcrumbList')?.itemListElement || [];
    check(list.length === items.length && list.every((v,i) => v['@type'] === 'ListItem' && v.position === i+1 && v.item === items[i] && v.name), path + ' invalid BreadcrumbList');
    if (tool) {
      const app = structured.filter(data => data['@type'] === 'WebApplication');
      const lead = nodes.find(n => n.tagName === 'p' && get(n,'class')?.split(/\s+/).includes('lead'));
      check(app.length === 1 && app[0].name === h1 && app[0].description === textOf(lead) &&
        app[0].inLanguage === locale.tag && app[0].url === origin+path && app[0].isAccessibleForFree === true &&
        app[0].applicationCategory === 'UtilitiesApplication' && !app[0].aggregateRating, path+' invalid WebApplication');
    }
  }
  const alternatives = tag('link').filter(n => get(n,'hreflang')).map(n=>({lang:get(n,'hreflang'),href:get(n,'href')}));
  if (indexable) {
    check(alternatives.length === locales.length+1 && alternatives.every(a => a.href.startsWith(origin+'/')), path+' invalid alternate count/origin');
    for (const other of locales) check(alternatives.some(a=>a.lang===other.tag && a.href===origin+localizedPath(source,other)),path+' incorrect '+other.tag+' alternate');
    check(alternatives.some(a=>a.lang==='x-default' && a.href===origin+source),path+' incorrect language fallback');
  } else check(!alternatives.length,path+' unexpected alternates on an error page');
  const picker = nodes.find(n => get(n,'data-language-picker') !== undefined);
  const pickerLinks = picker ? flatten(picker).filter(n => n.tagName === 'a') : [];
  check(pickerLinks.length===locales.length && locales.every(l=>pickerLinks.some(n=>get(n,'lang')===l.tag && get(n,'href')===localizedPath(source,l))),path+' incomplete language switcher');
  check(pickerLinks.filter(n=>get(n,'aria-current')==='page').length===1,path+' ambiguous active language');
  output.set(path, {indexable, anchors, nearby, ids:new Set(ids), alternates:alternatives});
}

const sitemap = [];
let inLoc = false, value = '';
const xml = new SaxesParser({xmlns:true});
xml.on('opentag', tag => {
  if (tag.local === 'loc') { inLoc = true; value = ''; }
});
xml.on('text', s => { if (inLoc) value += s; });
xml.on('closetag', tag => {
  if (tag.local === 'loc') { inLoc = false; sitemap.push(value.trim()); }
});
xml.write(await readFile(resolve(dist,'sitemap.xml'),'utf8')).close();
const indexed = [...output].filter(([,p]) => p.indexable).map(([path]) => origin + path);
check(sitemap.length === new Set(sitemap).size, 'Duplicate sitemap loc');
check(JSON.stringify(sitemap.sort()) === JSON.stringify(indexed.sort()), 'Sitemap differs from canonical, indexable HTML pages');
for(const path of expectedPages.keys()) check(output.has(path), 'Missing generated page ' + path);
const robots = robotParser(origin + '/robots.txt', await readFile(resolve(dist,'robots.txt'),'utf8'));
check(robots.getSitemaps().includes(origin + '/sitemap.xml'), 'Missing robots sitemap declaration');
for (const url of indexed) check(robots.isAllowed(url,'Googlebot') !== false, url + ' blocked in robots.txt');

const incomingTools = new Map([...toolRegistry.keys()].map(p => [p, new Set()]));
const relatedIn = new Map([...toolRegistry.keys()].map(p => [p,new Set()]));
const routes = new Map();
let internalLinks = 0, fragmentLinks = 0;
for (const [path, page] of output) {
  const targets = new Set();
  for (const anchor of page.anchors) {
    const url = new URL(anchor, origin + path);
    if (url.origin !== origin) continue;
    internalLinks++;
    const target = output.get(url.pathname);
    check(target || files.has(decodeURIComponent(url.pathname.slice(1))), path + ' broken link ' + anchor);
    if (!target) continue;
    targets.add(url.pathname);
    if (url.hash) {
      fragmentLinks++;
      check(target.ids.has(decodeURIComponent(url.hash.slice(1))), path + ' missing fragment ' + anchor);
    }
    if (path !== url.pathname) incomingTools.get(url.pathname)?.add(path);
  }
  for (const alternate of page.alternates) {
    const url = new URL(alternate.href, origin+path);
    check(url.origin === origin && output.has(url.pathname), path + ' unknown alternate ' + alternate.href);
    check(output.get(url.pathname)?.alternates.some(back => new URL(back.href, origin + url.pathname).href === origin + path), path + ' unreturned alternate ' + alternate.href);
  }
  if (toolRegistry.has(path)) for (const target of page.nearby) relatedIn.get(target)?.add(path);
  routes.set(path,targets);
}
const distances = new Map([['/',0]]);
for(const [path, distance] of distances) for(const target of routes.get(path) || []) {
  if(!distances.has(target)) distances.set(target,distance+1);
}
for (const url of indexed) check(distances.has(new URL(url).pathname), 'Unreachable canonical page ' + url);
const degrees = [...relatedIn.values()].map(x=>x.size);
check(degrees.every(n => n>0), 'Tool without a contextual inbound link');
const onlyFromHome = [...incomingTools.values()].filter(s=>s.size===1 && s.has('/')).length;
const report = {
  htmlPages:output.size, canonicalSitemapEntries:sitemap.length, toolPages:toolRegistry.size, hubs:hubRegistry.size,
  languages:locales.length, distinctTools:tools.length, distinctCategories:hubs.length, verifiedWebApplications:toolRegistry.size,
  uniqueIndexableTitles:titles.size, uniqueIndexableDescriptions:descriptions.size,
  verifiedSocialCards:socialCardPaths.size, uniqueSocialCardImages:socialCardDigests.size,
  internalLinkOccurrences:internalLinks, verifiedFragmentLinks:fragmentLinks, breadcrumbLists:toolRegistry.size+hubRegistry.size,
  linksBetweenTools:degrees.reduce((a,b)=>a+b,0), toolsWithIncomingRecommendations:degrees.filter(n=>n>0).length,
  minIncomingRecommendations:Math.min(...degrees), maxIncomingRecommendations:Math.max(...degrees), toolsLinkedOnlyFromHome:onlyFromHome,
  maxStaticAnchorHopsFromHome:Math.max(...distances.values()), issues,
};
await mkdir(resolve(root,'qa'),{recursive:true});
await writeFile(resolve(root,'qa/seo-navigation.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report,null,2));
assert.equal(issues.length,0,'See qa/seo-navigation.json');

