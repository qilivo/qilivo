import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parse, parseFragment, serialize } from 'parse5';
import { aboutLinkedCopy, locales, localizedPath, sitePages } from '../src/data/locales.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = resolve(root, process.env.QA_DIST || 'dist');
const origin = new URL(process.env.SITE_URL || 'https://qilivo.com').origin;
const attr = (node, name) => node.attrs?.find(a => a.name === name)?.value;
const normalize = value => value.trim().replace(/\s+/gu, ' ');
const textOf = node => node.nodeName === '#text' ? node.value : (node.childNodes || []).map(textOf).join('');
const textNode = (value, parentNode) => ({nodeName:'#text', value, parentNode});

function setAttr(node, name, value) {
  const attribute = node.attrs.find(a => a.name === name);
  if (attribute) attribute.value = value;
  else node.attrs.push({name, value});
}

function translateCopy(node, lookup, locale) {
  if (['svg','script','style','textarea','pre','code','kbd','samp','template'].includes(node.tagName)) return;
  if (attr(node,'translate') === 'no' || attr(node,'data-language-picker') !== undefined) return;
  if (node.nodeName === '#text') {
    const key = normalize(node.value);
    if (key && /\p{L}/u.test(key)) node.value = node.value.replace(/\S[\s\S]*\S|\S/u, () => lookup(key));
    return;
  }
  if (node.tagName === 'h1' && attr(node,'id') === 'hero-title') {
    const original = 'Free Tools for Everyone.';
    const replacement = lookup(original);
    if (replacement !== original) {
      const suffix = {de:'alle.',fr:'tous.',es:'todos.',it:'tutti.','pt-br':'todos.',nl:'iedereen.',pl:'każdego.'}[locale?.slug];
      node.childNodes = [textNode(replacement,node)];
      if (suffix && replacement.toLocaleLowerCase(locale.tag).endsWith(' '+suffix)) {
        const emphasis = parseFragment('<em></em>').childNodes[0];
        emphasis.parentNode = node;
        emphasis.childNodes = [textNode(replacement.slice(-suffix.length),emphasis)];
        node.childNodes = [textNode(replacement.slice(0,-suffix.length),node),emphasis];
      }
    }
    return;
  }
  if (node.tagName === 'option' && attr(node,'value') === undefined) {
    // A translated option label must never change the value read by the tool.
    setAttr(node,'value',normalize(textOf(node)));
  }
  for (const a of node.attrs || []) {
    if (['aria-label','aria-description','placeholder','title','alt'].includes(a.name) && /\p{L}/u.test(a.value))
      a.value = lookup(normalize(a.value));
    if (node.tagName === 'meta' && a.name === 'content' &&
        ['description','og:title','og:description','og:image:alt','twitter:title','twitter:description'].includes(attr(node,'name') || attr(node,'property')))
      a.value = lookup(normalize(a.value));
  }
  for (const child of node.childNodes || []) translateCopy(child, lookup,locale);
}

async function readTemplates() {
  const entries = await readdir(join(dist,'en'), {recursive:true,withFileTypes:true});
  const files = [...sitePages.map(page => page.path.slice(1)+'index.html'),'404.html',...entries.filter(e => e.isFile() && e.name === 'index.html')
    .map(e => relative(dist, join(e.parentPath,e.name)).split(sep).join('/'))].sort();
  return Promise.all(files.map(async file => ({
    route:'/'+file.replace(/index\.html$/, ''),
    html:await readFile(resolve(dist,file), 'utf8'),
  })));
}

async function extract(templates, file) {
  const keys = new Set(['Tool directory',...sitePages.flatMap(page => [page.cardTitle,page.cardSection])]);
  for (const {html} of templates)
    translateCopy(parse(html,{scriptingEnabled:false}), key => { keys.add(key); return key; });
  await mkdir(dirname(resolve(file)),{recursive:true});
  await writeFile(file, JSON.stringify([...keys].sort(),null,2)+'\n');
  console.log('Extracted '+keys.size+' distinct strings from '+templates.length+' English templates.');
}
function elements(node, result = []) {
  if (node.tagName) result.push(node);
  for (const child of node.childNodes || []) elements(child,result);
  return result;
}

function append(parent, markup) {
  const fragment = parseFragment(markup);
  for (const node of fragment.childNodes) {
    node.parentNode = parent;
    parent.childNodes.push(node);
  }
}

function remove(node) {
  const siblings = node.parentNode.childNodes;
  siblings.splice(siblings.indexOf(node),1);
}

function escapeAttribute(value) {
  return value.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;');
}

function picker(route, current) {
  const links = locales.map(locale => {
    const href = localizedPath(route,locale);
    return '<li><a href="'+escapeAttribute(href)+'" lang="'+locale.tag+'" hreflang="'+locale.tag+'"'+
      (locale === current ? ' aria-current="page"' : '')+'>'+locale.name+'</a></li>';
  });
  return '<details data-language-picker class="language-picker"><summary><span class="sr-only">'+current.label+' · </span>'+
    '<span lang="'+current.tag+'">'+current.name+'</span></summary><ul>'+links.join('')+'</ul></details>';
}

function imagePath(path) {
  return '/share-cards/'+(path === '/' ? 'home' : path.slice(1,-1))+'.png';
}

function localizeLinkedPrivacyText(document,locale) {
  const section = elements(document).find(n => attr(n,'id') === 'privacy');
  const paragraphs = elements(section).filter(n => n.tagName === 'p' && elements(n).some(c => c.tagName === 'a'));
  const sentences = aboutLinkedCopy[locale.slug];
  if (paragraphs.length !== sentences.length) throw Error('Review the localized paragraphs with privacy links.');
  for (const [i,paragraph] of paragraphs.entries()) {
    const anchors = elements(paragraph).filter(n => n.tagName === 'a');
    const parts = sentences[i].split(/(\{\d+\})/u);
    const used = [];
    paragraph.childNodes = parts.filter(Boolean).map(part => {
      const match = /^\{(\d+)\}$/u.exec(part);
      if (!match) return textNode(part,paragraph);
      const index = Number(match[1]);
      if (!anchors[index] || used.includes(index)) throw Error('Invalid link in '+locale.tag+' privacy copy.');
      used.push(index);
      return anchors[index];
    });
    if (used.length !== anchors.length) throw Error('Missing link in '+locale.tag+' privacy copy.');
  }
}

export function localize(template, locale, routes, lookup) {
  const document = parse(template.html,{scriptingEnabled:false});
  const nodes = elements(document);
  const head = nodes.find(n => n.tagName === 'head');
  const current = localizedPath(template.route,locale);
  const isError = template.route === '/404.html';
  setAttr(nodes.find(n => n.tagName === 'html'),'lang',locale.tag);

  // Keep generation repeatable when working against an already localized EN build.
  for (const node of nodes) {
    if (attr(node,'data-language-picker') !== undefined || attr(node,'data-localization') !== undefined) remove(node);
  }
  if (locale.slug !== 'en') {
    translateCopy(document,lookup,locale);
    if (template.route === '/about/') localizeLinkedPrivacyText(document,locale);
  }

  for (const node of elements(document)) {
    if (node.tagName === 'a') {
      const href = attr(node,'href');
      if (!href || !href.startsWith('/') || href.startsWith('//')) continue;
      const url = new URL(href,origin);
      if (routes.has(url.pathname)) setAttr(node,'href',localizedPath(url.pathname,locale)+url.search+url.hash);
    }
    if (node.tagName === 'link' && attr(node,'rel') === 'canonical') setAttr(node,'href',origin+current);
    if (node.tagName === 'meta' && attr(node,'property') === 'og:url') setAttr(node,'content',origin+current);
    if (node.tagName === 'meta' && attr(node,'property') === 'og:image')
      setAttr(node,'content',origin+imagePath(isError ? localizedPath('/',locale) : current));
    if (node.tagName === 'script' && attr(node,'type') === 'application/ld+json') {
      const data = JSON.parse(textOf(node));
      if (data['@type'] === 'BreadcrumbList') {
        for (const crumb of data.itemListElement) {
          const path = new URL(crumb.item).pathname;
          if (routes.has(path)) crumb.item = origin+localizedPath(path,locale);
          crumb.name = lookup(crumb.name);
        }
        node.childNodes = [textNode(JSON.stringify(data).replaceAll('<','\\u003c'),node)];
      }
    }
  }
  const navigation = elements(document).find(node => node.tagName === 'header').childNodes;
  const mainNav = navigation.flatMap(n => elements(n)).find(n => n.tagName === 'nav');
  // Keep the language control beside the brand on narrow screens. The DOM
  // order matches keyboard navigation on both desktop and mobile.
  const language = parseFragment(picker(template.route,locale)).childNodes[0];
  language.parentNode = mainNav.parentNode;
  const headerItems = mainNav.parentNode.childNodes;
  headerItems.splice(headerItems.indexOf(mainNav),0,language);
  if (!isError) {
    for (const alternate of locales) append(head,'<link data-localization rel="alternate" hreflang="'+alternate.tag+
      '" href="'+escapeAttribute(origin+localizedPath(template.route,alternate))+'">');
    append(head,'<link data-localization rel="alternate" hreflang="x-default" href="'+escapeAttribute(origin+template.route)+'">');
  }
  if (/^\/en\/[^/]+\/[^/]+\/$/.test(template.route)) {
    const visible = elements(document);
    const name = textOf(visible.find(n => n.tagName === 'h1'));
    const summary = visible.find(n => n.tagName === 'p' && (attr(n,'class') || '').split(' ').includes('lead'));
    const description = summary ? textOf(summary) : attr(visible.find(n => attr(n,'name') === 'description') || {},'content') || name;
    const app = {'@context':'https://schema.org','@type':'WebApplication',name,description,
      url:origin+current,inLanguage:locale.tag,isAccessibleForFree:true,applicationCategory:'UtilitiesApplication'};
    append(head,'<script data-localization type="application/ld+json">'+JSON.stringify(app).replaceAll('<','\\u003c')+'</script>');
  }
  if (locale.slug !== 'en') {
    // Tool modules read their messages on first execution. Load this single
    // first-party table after the CSP metadata, before any executable script.
    const dictionary = parseFragment('<script data-localization src="/i18n/'+locale.slug+'.js"></script>').childNodes[0];
    dictionary.parentNode = head;
    const firstScript = head.childNodes.findIndex(n => n.tagName === 'script');
    head.childNodes.splice(firstScript < 0 ? head.childNodes.length : firstScript,0,dictionary);
    if (['hi','ja','ko'].includes(locale.slug))
      append(head,'<link data-localization rel="stylesheet" href="/fonts/lang/'+locale.slug+'/font.css">');
  }
  return serialize(document);
}

async function generatePages(templates) {
  const routes = new Set(templates.map(t => t.route));
  const dictionaries = new Map();
  const keys = new Set();
  for (const {html} of templates)
    translateCopy(parse(html,{scriptingEnabled:false}), key => {keys.add(key);return key;});
  for (const locale of locales.filter(l => l.slug !== 'en')) {
    const dict = JSON.parse(await readFile(resolve(root,'src/i18n/messages',locale.slug+'.json'),'utf8'));
    const missing = [...keys].filter(key => typeof dict[key] !== 'string' || !dict[key].trim());
    if (missing.length) throw new Error(locale.tag+' is missing '+missing.length+' static translations; first: '+JSON.stringify(missing.slice(0,4)));
    dictionaries.set(locale.slug,dict);
  }
  const urls = [];
  for (const locale of locales) {
    const dict = dictionaries.get(locale.slug);
    const lookup = key => dict ? dict[key] : key;
    for (const template of templates) {
      const current = localizedPath(template.route,locale);
      const html = localize(template,locale,routes,lookup);
      const file = join(dist,current.slice(1),current.endsWith('/') ? 'index.html' : '');
      await mkdir(dirname(file),{recursive:true});
      await writeFile(file,html);
      if (template.route !== '/404.html') urls.push(origin+current);
    }
  }
  await writeFile(join(dist,'sitemap.xml'),'<?xml version="1.0" encoding="UTF-8"?>\n'+
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'+
    urls.map(url => '<url><loc>'+escapeAttribute(url)+'</loc></url>').join('\n')+'\n</urlset>\n');
  const {generateCards} = await import('./share-images.mjs');
  for (const locale of locales.filter(l => l.slug !== 'en'))
    await generateCards({locale,root:dist,dictionary:dictionaries.get(locale.slug)});
  console.log('Prepared '+templates.length*locales.length+' HTML pages, '+urls.length+' canonical URLs and '+locales.length+' languages.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const templates = await readTemplates();
  if (process.argv[2] === '--extract') {
    if (!process.argv[3]) throw Error('Specify the JSON destination after --extract.');
    await extract(templates,process.argv[3]);
  } else {
    await generatePages(templates);
  }
}

