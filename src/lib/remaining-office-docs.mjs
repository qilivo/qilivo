import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { numericEntities } from './xhtml-entities.mjs';

const w = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
export const xml = (data) => {
  const source = typeof data === 'string' ? data : strFromU8(data);
  if (/<!DOCTYPE|<!ENTITY/i.test(source)) throw Error('Custom XML entities are unsupported.');
  const doc = new DOMParser().parseFromString(source, 'application/xml');
  if (doc.getElementsByTagNameNS('*', 'parsererror').length) throw Error('The file contains invalid XML.');
  return doc;
};
// EPUB 2 books declare an XHTML or OEB document type and use named entities such as
// &nbsp;. The declaration is dropped when it only names a public type; a declaration
// that defines its own entities is still refused.
function publicationSource(data) {
  const source = (typeof data === 'string' ? data : strFromU8(data)).replace(/^\uFEFF/, '');
  return numericEntities(source.replace(/<!DOCTYPE\s+[^\[<>]*>/i, ''));
}
const publicationXml = (data) => xml(publicationSource(data));
const saveXml = (doc) => strToU8(new XMLSerializer().serializeToString(doc));
export const children = (doc, tag) => Array.from(doc.getElementsByTagNameNS('*', tag));
export const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export async function archive(file) {
  if (file.size > 25 * 1024 * 1024) throw Error('Choose a file up to 25 MiB.');
  const paths = new Set();
  let total = 0,
    count = 0;
  return unzipSync(new Uint8Array(await file.arrayBuffer()), {
    filter(f) {
      if (++count > 4500 || (total += f.originalSize) > 96 * 1024 * 1024 || f.originalSize > 32 * 1024 * 1024)
        throw Error('This package exceeds the local expansion limit.');
      if (/(^|\/)\.\.?(\/|$)|^[/\\]|^[A-Z]:|\\|\0/i.test(f.name) ||
          paths.has(f.name) || Object.hasOwn(Object.prototype, f.name))
        throw Error('The package contains an unsupported file path.');
      paths.add(f.name);
      return !f.name.endsWith('/');
    },
  });
}
export function relpath(base, path) {
  if (/^[a-z][\w+.-]*:|^\/\//i.test(path)) return '';
  const result = path.startsWith('/') ? [] : base.split('/').slice(0, -1);
  for (const segment of decodeURIComponent(path.split('#')[0]).split('/')) {
    if (segment === '..') {
      if (!result.length) return '';
      result.pop();
    } else if (segment && segment !== '.') result.push(segment);
  }
  return result.join('/');
}
export function fileStem(name) {
  return name.replace(/\.[^.]+$/, '') || 'document';
}
export function textFile(name, content, type = 'text/plain;charset=utf-8') {
  return { name, blob: new Blob([content], { type }) };
}
export function zipFile(name, files, type = 'application/zip') {
  return { name, blob: new Blob([zipSync(files, { level: 5 })], { type }) };
}
const docxType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
function wordDoc(parts) {
  if (!parts['word/document.xml']) throw Error('Choose a valid DOCX document.');
  return xml(parts['word/document.xml']);
}
const wordAttr = (el, attr) => el.getAttributeNS(w, attr) ?? el.getAttribute('w:' + attr) ?? '';
function isOn(el) {
  return el && !/^(false|0|off)$/i.test(wordAttr(el, 'val'));
}
function hiddenTextStyles(parts) {
  const paths = new Set(['word/styles.xml', 'word/stylesWithEffects.xml'].filter((name) => parts[name]));
  const relationships = parts['word/_rels/document.xml.rels'];
  if (relationships) {
    for (const rel of children(xml(relationships), 'Relationship')) {
      if (!/\/(styles|stylesWithEffects)$/.test(rel.getAttribute('Type') || '')) continue;
      const path = relpath('word/document.xml', rel.getAttribute('Target') || '');
      if (rel.getAttribute('TargetMode') === 'External' || !parts[path])
        return 'Style sheet unavailable';
      paths.add(path);
    }
  }
  for (const path of paths) {
    const styles = xml(parts[path]);
    if (['vanish', 'webHidden'].some((tag) => Array.from(styles.getElementsByTagNameNS(w, tag)).some(isOn)))
      return 'Present';
  }
  return 'None found';
}
function requireInspectableText(parts) {
  const styles = hiddenTextStyles(parts);
  if (styles === 'Style sheet unavailable')
    throw Error('A referenced style sheet is unavailable. In Word, review hidden text and save a plain-text copy before sharing.');
  if (styles === 'Present')
    throw Error('This document defines styles that can hide text. In Word, review hidden text and save a plain-text copy before sharing.');
}
function visibleText(el) {
  if (el.nodeType !== 1) return '';
  if (el.namespaceURI === w) {
    // Paragraph properties can contain tab-stop definitions, not document text.
    if (['del', 'moveFrom', 'instrText', 'delText', 'pPr', 'rPr', 'sdtPr'].includes(el.localName)) return '';
    if (
      el.localName === 'r' &&
      children(el, 'rPr').some(
        (pr) => children(pr, 'vanish').some(isOn) || children(pr, 'webHidden').some(isOn),
      )
    )
      return '';
    if (el.localName === 't') return el.textContent;
    if (el.localName === 'tab') return '\t';
    if (['br', 'cr'].includes(el.localName)) return '\n';
  }
  return [...el.children].map(visibleText).join('');
}
// Paragraph styles and list definitions that decide how a paragraph is written as Markdown.
function wordOutline(parts) {
  const styles = new Map(),
    lists = new Map();
  const part = (name) => {
    try {
      return parts?.[name] ? xml(parts[name]) : null;
    } catch {
      return null;
    }
  };
  // Direct children only: tracked property changes keep the earlier settings in nested copies.
  const first = (el, tag) => (el ? [...el.children].find((n) => n.namespaceURI === w && n.localName === tag) : undefined);
  const value = (el, tag) => (first(el, tag) ? wordAttr(first(el, tag), 'val') : '');
  const sheet = part('word/styles.xml');
  for (const style of sheet ? children(sheet, 'style') : []) {
    const num = first(first(style, 'pPr'), 'numPr');
    styles.set(wordAttr(style, 'styleId'), {
      name: value(style, 'name'),
      parent: value(style, 'basedOn'),
      numId: value(num, 'numId'),
      level: value(num, 'ilvl'),
    });
  }
  const numbering = part('word/numbering.xml');
  if (numbering) {
    const formats = new Map();
    for (const abstract of children(numbering, 'abstractNum'))
      formats.set(
        wordAttr(abstract, 'abstractNumId'),
        new Map(
          children(abstract, 'lvl').map((lvl) => [wordAttr(lvl, 'ilvl'), value(lvl, 'numFmt')]),
        ),
      );
    for (const num of children(numbering, 'num')) {
      lists.set(wordAttr(num, 'numId'), formats.get(value(num, 'abstractNumId')) ?? new Map());
    }
  }
  // Follow "based on" links, so a style that inherits its list or heading is recognised too.
  function inherited(id, pick) {
    for (let hops = 0, style = styles.get(id); style && hops < 12; hops++, style = styles.get(style.parent)) {
      const found = pick(style);
      if (found) return found;
    }
    return '';
  }
  return {
    heading(id) {
      const level = (text) => /^heading\s*([1-6])$/i.exec(text || '')?.[1];
      return Number(level(id) || inherited(id, (style) => level(style.name)) || 0);
    },
    title: (id) => /^title$/i.test(id) || /^title$/i.test(styles.get(id)?.name || ''),
    style: (properties) => value(properties, 'pStyle'),
    list(properties, id) {
      const direct = first(properties, 'numPr');
      const own = (tag) => value(direct, tag);
      const numId = own('numId') || inherited(id, (style) => style.numId);
      // Word uses list 0 to switch numbering off for one paragraph.
      if (numId === '0') return null;
      const named = inherited(id, (style) => /^list\s*(bullet|number)/i.exec(style.name)?.[1]) || /^list\s*(bullet|number)/i.exec(id)?.[1];
      if (!numId && !named) return null;
      // "List Bullet 2" and "List Number 3" are the indented variants of the built-in list styles.
      const variant = /^list\s*(?:bullet|number)\s*([2-9])$/i.exec(styles.get(id)?.name || id)?.[1];
      const level = Math.max(0, Math.min(8, Number(own('ilvl') || inherited(id, (style) => style.level) || (variant ? variant - 1 : 0)) || 0));
      const format = lists.get(numId)?.get(String(level)) || (named && /number/i.test(named) ? 'decimal' : 'bullet');
      return { key: numId || 'style:' + id, level, ordered: !['bullet', 'none', ''].includes(format) };
    },
  };
}
function markedDeleted(node, property, marker) {
  return [...node.children].some((p) => p.namespaceURI === w && p.localName === property &&
    [...p.children].some((m) => m.namespaceURI === w && m.localName === marker));
}
function blocks(doc, markdown, parts) {
  // Each entry is one block; list items that follow each other form one tight list.
  const lines = [],
    outline = markdown ? wordOutline(parts) : null,
    counters = new Map();
  let listOpen = false;
  function add(text, item = false) {
    lines.push((markdown && lines.length ? (item && listOpen ? '\n' : '\n\n') : lines.length ? '\n' : '') + text);
    listOpen = item;
  }
  function walk(parent) {
    for (const entry of parent.children) {
      if (entry.namespaceURI !== w) continue;
      if (entry.localName === 'p') {
        const text = visibleText(entry);
        if (!markdown) {
          add(text);
          continue;
        }
        // Blank paragraphs only add spacing in Word; Markdown separates blocks by itself.
        if (!text.trim()) continue;
        const properties = [...entry.children].find((n) => n.namespaceURI === w && n.localName === 'pPr');
        const id = outline.style(properties);
        const heading = outline.heading(id),
          list = heading ? null : outline.list(properties, id);
        if (heading) add('#'.repeat(heading) + ' ' + text.replace(/\s*\n\s*/g, ' '));
        else if (outline.title(id)) add('# ' + text.replace(/\s*\n\s*/g, ' '));
        else if (list) {
          let marker = '- ';
          if (list.ordered) {
            const key = list.key + '/' + list.level,
              number = (counters.get(key) || 0) + 1;
            counters.set(key, number);
            // A new item restarts the numbering of the levels below it.
            for (const other of counters.keys())
              if (other.startsWith(list.key + '/') && Number(other.slice(list.key.length + 1)) > list.level)
                counters.delete(other);
            marker = number + '. ';
          }
          const indent = '    '.repeat(list.level);
          add(indent + marker + text.replace(/\n/g, '\n' + indent + ' '.repeat(marker.length)), true);
        } else add(text.replace(/\n/g, '  \n'));
      } else if (entry.localName === 'tbl') {
        const rows = [...entry.children]
          .filter((n) => n.namespaceURI === w && n.localName === 'tr' && !markedDeleted(n, 'trPr', 'del'))
          .map((row) =>
            [...row.children]
              .filter((n) => n.namespaceURI === w && n.localName === 'tc' && !markedDeleted(n, 'tcPr', 'cellDel'))
              .map((cell) =>
                [...cell.children]
                  .filter((n) => n.localName === 'p')
                  .map(visibleText)
                  .join(' '),
              ),
          );
        if (!markdown) for (const r of rows) add(r.join('\t'));
        else if (rows.length) {
          const width = rows.reduce((max, r) => Math.max(max, r.length), 0);
          if (!width) continue;
          if (width * rows.length > 300000) throw Error('The expanded table exceeds 300,000 cells.');
          const line = (r) =>
            '| ' +
            Array.from({ length: width }, (_, i) =>
              (r[i] || '').replace(/\|/g, '\\|').replace(/\n/g, ' '),
            ).join(' | ') +
            ' |';
          // The rows of one table stay on consecutive lines: a blank line would end the table.
          add([line(rows[0]), line(Array(width).fill('---')), ...rows.slice(1).map(line)].join('\n'));
        }
      } else if (['sdt', 'sdtContent', 'ins', 'customXml', 'moveTo', 'smartTag'].includes(entry.localName)) walk(entry);
    }
  }
  const body = children(doc, 'body')[0];
  if (!body) throw Error('The document has no Word body.');
  walk(body);
  return lines.join('');
}
const revisionNames = new Set([
  'del',
  'moveFrom',
  'moveFromRangeStart',
  'moveFromRangeEnd',
  'moveToRangeStart',
  'moveToRangeEnd',
  'commentRangeStart',
  'commentRangeEnd',
  'commentReference',
  'cellDel',
  'cellIns',
  'cellMerge',
  'numberingChange',
]);
function properties(parts) {
  const result = [];
  for (const key of ['docProps/core.xml', 'docProps/custom.xml'])
    if (parts[key]) {
      for (const n of xml(parts[key]).documentElement.children)
        result.push([n.getAttribute('name') || n.localName, n.textContent.trim()]);
    }
  return result;
}
export function wordInspection(parts) {
  wordDoc(parts);
  const info = {
    properties: properties(parts),
    hidden: [],
    hiddenTextStyles: hiddenTextStyles(parts),
    comments: [],
    headers: [],
    footers: [],
    attachments: [],
    revisions: 0,
  };
  for (const [name, raw] of Object.entries(parts)) {
    if (/^word\/embeddings\//.test(name)) info.attachments.push(name);
    if (!/^word\/(?:document|header\d+|footer\d+|footnotes|endnotes|comments)\.xml$/.test(name)) continue;
    const d = xml(raw);
    if (/\/comments\.xml$/.test(name)) {
      info.comments.push(...children(d, 'comment').map((n) => visibleText(n)));
      continue;
    }
    if (/\/header/.test(name)) info.headers.push(...children(d, 'p').map(visibleText));
    if (/\/footer/.test(name)) info.footers.push(...children(d, 'p').map(visibleText));
    for (const run of children(d, 'r'))
      if (
        children(run, 'rPr').some(
          (pr) => children(pr, 'vanish').some(isOn) || children(pr, 'webHidden').some(isOn),
        )
      )
        info.hidden.push(
          children(run, 't')
            .map((n) => n.textContent)
            .join(''),
        );
    for (const tag of ['ins', 'del', 'moveFrom', 'moveTo']) info.revisions += children(d, tag).length;
  }
  return info;
}
function removeParts(parts, predicate) {
  for (const name of Object.keys(parts)) if (predicate(name)) delete parts[name];
  for (const [name, raw] of Object.entries(parts)) {
    if (name.endsWith('.rels')) {
      const d = xml(raw);
      const base = name.replace(/(^|\/)_rels\//, '$1').replace(/\.rels$/, '');
      let changed = false;
      for (const rel of [...d.documentElement.children])
        if (predicate(relpath(base, rel.getAttribute('Target') || ''))) {
          rel.remove();
          changed = true;
        }
      if (changed) parts[name] = saveXml(d);
    }
  }
  if (parts['[Content_Types].xml']) {
    const doc = xml(parts['[Content_Types].xml']);
    for (const node of [...doc.documentElement.children])
      if (predicate((node.getAttribute('PartName') || '').replace(/^\//, ''))) node.remove();
    parts['[Content_Types].xml'] = saveXml(doc);
  }
}
async function cleanedWord(file, rank) {
  const parts = await archive(file);
  wordDoc(parts);
  if (Object.keys(parts).some((key) => /^_xmlsignatures\//i.test(key)))
    throw Error('Choose an unsigned document. Editing a signed package would invalidate its signature.');
  if (rank === 103) {
    removeParts(parts, (n) => n === 'docProps/custom.xml');
    for (const path of ['docProps/core.xml', 'docProps/app.xml'])
      if (parts[path]) {
        const d = xml(parts[path]);
        for (const n of [...d.documentElement.children])
          if (
            path.includes('core') ||
            ['Company', 'Manager', 'Template', 'HyperlinkBase'].includes(n.localName)
          )
            n.remove();
        parts[path] = saveXml(d);
      }
  } else {
    removeParts(parts, (n) =>
      /^word\/(?:comments[^/]*|people|persons)\.xml$|^word\/_rels\/comments[^/]*\.rels$/i.test(n),
    );
    for (const [name, raw] of Object.entries(parts))
      if (name.startsWith('word/') && name.endsWith('.xml')) {
        const d = xml(raw);
        for (const [element, property, marker] of [
          ['tr', 'trPr', 'del'],
          ['tc', 'tcPr', 'cellDel'],
        ]) {
          for (const node of [...d.getElementsByTagNameNS(w, element)]) {
            if (markedDeleted(node, property, marker)) node.remove();
          }
        }
        for (const paragraph of [...d.getElementsByTagNameNS(w, 'p')].reverse()) {
          const next = paragraph.nextElementSibling;
          const properties = [...paragraph.children].find((p) => p.localName === 'pPr');
          if (next?.localName !== 'p' || !properties) continue;
          const mark = [...properties.children].find((p) => p.localName === 'rPr');
          if (!mark || ![...mark.children].some((m) => m.localName === 'del')) continue;
          for (const run of [...next.children]) if (run.localName !== 'pPr') paragraph.append(run);
          next.remove();
        }
        for (const n of [...d.getElementsByTagName('*')].reverse()) {
          if (n.namespaceURI !== w) continue;
          const tag = n.localName;
          if (revisionNames.has(tag) || /PrChange$|^trackRevisions$|^delText$|^tblGridChange$/.test(tag))
            n.remove();
          else if (tag === 'ins' || tag === 'moveTo') {
            n.replaceWith(...n.childNodes);
          } else
            for (const a of [...n.attributes])
              if (
                a.namespaceURI === w &&
                (/^rsid/.test(a.localName) || ['author', 'initials'].includes(a.localName))
              )
                n.removeAttributeNode(a);
        }
        parts[name] = saveXml(d);
      }
    if (parts['docProps/core.xml']) {
      const d = xml(parts['docProps/core.xml']);
      for (const n of [...d.documentElement.children])
        if (['creator', 'lastModifiedBy'].includes(n.localName)) n.remove();
      parts['docProps/core.xml'] = saveXml(d);
    }
  }
  const result = zipFile(
    fileStem(file.name) + (rank === 103 ? '-properties-removed' : '-revisions-accepted') + '.docx',
    parts,
    docxType,
  );
  const checked = wordInspection(await archive(result.blob));
  if (rank === 62 && (checked.revisions || checked.comments.length))
    throw Error('The copy still contains revision records.');
  if (rank === 103 && checked.properties.length) throw Error('Document properties remain in the output.');
  return {
    files: [result],
    report:
      rank === 103
        ? 'Reopened the copy. Core and custom properties: 0.'
        : 'Reopened the copy. Tracked insertions/deletions and comment entries: 0.',
  };
}
export async function wordOperation(rank, file) {
  if (rank === 103 || rank === 62) return cleanedWord(file, rank);
  const parts = await archive(file),
    doc = wordDoc(parts);
  if (rank === 177) return { report: JSON.stringify(wordInspection(parts), null, 2) };
  requireInspectableText(parts);
  const markdown = rank === 118,
    contents = blocks(doc, markdown, parts);
  return {
    report: contents || 'The document body has no visible text.',
    files: [textFile(fileStem(file.name) + (markdown ? '.md' : '.txt'), contents)],
  };
}
export async function markdownPreview(source) {
  if (!source.trim() || source.length > 500000) throw Error('Enter Markdown text up to 500,000 characters.');
  const [{ marked }, { default: purifier }] = await Promise.all([import('marked'), import('dompurify')]);
  const html = purifier.sanitize(await marked.parse(source), {
    ALLOWED_TAGS: [
      'p',
      'h1',
      'h2',
      'h3',
      'h4',
      'h5',
      'h6',
      'ul',
      'ol',
      'li',
      'blockquote',
      'em',
      'strong',
      'del',
      'code',
      'pre',
      'table',
      'thead',
      'tbody',
      'tr',
      'th',
      'td',
      'hr',
      'br',
      'a',
    ],
    ALLOWED_ATTR: [],
    ALLOW_DATA_ATTR: false,
  });
  return {
    html,
    files: [
      textFile(
        'preview.html',
        '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Markdown preview</title><body>' +
          html +
          '</body></html>',
        'text/html',
      ),
    ],
  };
}
export async function epubBook(file) {
  const parts = await archive(file),
    container = parts['META-INF/container.xml'];
  if (!container) throw Error('Choose an EPUB with an unencrypted reading order.');
  const root = children(publicationXml(container), 'rootfile')[0]?.getAttribute('full-path');
  if (!root || !parts[root]) throw Error('The EPUB package is missing.');
  const opf = publicationXml(parts[root]),
    manifest = new Map(children(opf, 'item').map((n) => [n.getAttribute('id'), n]));
  const chapters = children(opf, 'itemref')
    .map((ref) => manifest.get(ref.getAttribute('idref')))
    .filter(Boolean)
    .map((n) => relpath(root, n.getAttribute('href') || ''))
    .filter((p) => p && parts[p]);
  if (!chapters.length) throw Error('The EPUB has no readable chapters.');
  if (chapters.length > 4500) throw Error('This package exceeds the local expansion limit.');
  const { parse } = await import('parse5');
  const signature = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  const key =
    'qilivo-epub-' + Array.from(new Uint8Array(signature), (n) => n.toString(16).padStart(2, '0')).join('');
  function chapter(index) {
    const path = chapters[index];
    const raw = publicationSource(parts[path]);
    let body, title;
    try {
      const d = xml(raw);
      body = children(d, 'body')[0];
      title = children(d, 'title')[0]?.textContent;
    } catch (error) {
      // An HTML DOMParser can request resources from the book before sanitizing.
      // parse5 creates only a data tree, so malformed chapters stay offline too.
      if (/<!DOCTYPE|<!ENTITY/i.test(raw)) throw error;
      const html = parse(raw).childNodes.find(n => n.tagName === 'html');
      body = html?.childNodes.find(n => n.tagName === 'body');
      title = html?.childNodes.find(n => n.tagName === 'head')?.childNodes
        .find(n => n.tagName === 'title')?.childNodes.map(n => n.value || '').join('');
    }
    if (!body) throw Error('This chapter is not readable XHTML.');
    function render(n, depth = 0) {
      if (depth > 128) throw Error('Use at most 128 nested XML levels.');
      if (n.nodeType === 3 || n.nodeType === 4 || n.nodeName === '#text') return esc(n.nodeValue ?? n.value);
      const tag = (n.localName || n.tagName || '').toLowerCase();
      if (!tag || ['script','style','iframe','object','form','link','svg','head','template'].includes(tag)) return '';
      const inside = [...n.childNodes].map(child => render(child, depth + 1)).join('');
      if (
        !/^(h[1-6]|p|em|strong|i|b|ul|li|ol|pre|code|blockquote|table|tbody|thead|tr|th|td|br|div|span|section|hr)$/.test(
          tag,
        )
      )
        return inside;
      // Line breaks and rules have no content; a closing tag would add a second break.
      if (tag === 'br' || tag === 'hr') return '<' + tag + '>';
      return '<' + tag + '>' + inside + '</' + tag + '>';
    }
    return { title: title || 'Chapter ' + (index + 1), html: render(body) };
  }
  return { count: chapters.length, key, chapter };
}
export function docxReleaseText(parts, terms) {
  requireInspectableText(parts);
  const text = blocks(wordDoc(parts), false);
  let cleaned = text;
  for (const term of terms) cleaned = cleaned.split(term).join('[redacted]');
  if (terms.some((t) => cleaned.includes(t))) throw Error('A selected phrase remains after redaction.');
  return {
    files: [textFile('release-copy.txt', cleaned)],
    report:
      'Created a plain-text publication copy from the visible body. Headers, comments, revision records, embedded objects and package metadata are omitted.',
  };
}
