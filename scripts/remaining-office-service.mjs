import { access, mkdtemp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { unzipSync, zipSync } from 'fflate';
import { SaxesParser } from 'saxes';

const formats = {
  xlsx: ['xl/workbook.xml', 'calc_pdf_Export'],
  docx: ['word/document.xml', 'writer_pdf_Export'],
  pptx: ['ppt/presentation.xml', 'impress_pdf_Export'],
};
const limit = 25 * 1024 * 1024;
let running = 0;

async function executable() {
  const cache = join(process.env.LOCALAPPDATA || tmpdir(), 'Qilivo', 'office', '26.8.3', 'app');
  const candidates = [
    process.env.QILIVO_SOFFICE,
    join(cache, 'program', 'soffice.com'),
    join(cache, 'LibreOffice', 'program', 'soffice.com'),
    join(process.env.ProgramFiles || 'C:/Program Files', 'LibreOffice', 'program', 'soffice.com'),
    '/usr/bin/libreoffice',
    '/usr/bin/soffice',
    '/Applications/LibreOffice.app/Contents/MacOS/soffice',
  ].filter(Boolean);
  for (const path of candidates) {
    try {
      await access(path);
      return path;
    } catch {}
  }
  throw new Error(
    'Install LibreOffice locally or set QILIVO_SOFFICE to the local soffice executable, then restart the preview.',
  );
}
const externalCode =
  /\b(?:DDE(?:AUTO)?|INCLUDETEXT|INCLUDEPICTURE|WEBSERVICE|RTD|IMPORTXML|FILTERXML|SQLREQUEST|HYPERLINKBASE)\b/i;
const fieldNodes = new Set(['instrText', 'f', 'formula', 'formula1', 'formula2']);
const activeElements = new Set([
  'altChunk',
  'attachedTemplate',
  'externalData',
  'oleObject',
  'object',
  'webExtension',
  'externalBook',
  'ddeLink',
  'externalLink',
]);

function inspectXml(bytes, filename) {
  const littleEndian = (bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 60 && bytes[1] === 0);
  const bigEndian = (bytes[0] === 0xfe && bytes[1] === 0xff) || (bytes[0] === 0 && bytes[1] === 60);
  const encoding = littleEndian ? 'utf-16le' : bigEndian ? 'utf-16be' : 'utf-8';
  const xml = new TextDecoder(encoding, { fatal: true }).decode(bytes);
  const parser = new SaxesParser({ xmlns: true });
  const relationshipFile = filename.endsWith('.rels');
  const svg = /\.svg$/i.test(filename);
  let instruction = null;
  function rejectActive() {
    throw Error('Remove active fields or external resources before converting.');
  }
  parser.on('doctype', () => {
    throw Error('Office documents with custom XML entities cannot be opened.');
  });
  parser.on('processinginstruction', (info) => {
    if (info.target === 'xml-stylesheet') rejectActive();
  });
  parser.on('opentag', (node) => {
    const attrs = Object.fromEntries(Object.values(node.attributes).map((a) => [a.local, a.value]));
    if (relationshipFile && node.local === 'Relationship') {
      const external = attrs.TargetMode?.toLowerCase() === 'external';
      const hyperlink = attrs.Type?.endsWith('/hyperlink');
      const outside = /^(?:[a-z][\w.+-]*:|[/\\]{2})/i.test(attrs.Target?.trim() || '');
      if ((external || outside) && !(external && hyperlink && /^(?:https?:|mailto:)/i.test(attrs.Target)))
        throw Error('Remove externally linked resources before converting.');
      if (
        /\/(?:attachedTemplate|vbaProject|oleObject|externalLink|aFChunk|webextension)$/i.test(
          attrs.Type || '',
        )
      )
        rejectActive();
    }
    if (activeElements.has(node.local) || /macroEnabled|vbaProject|activeX/i.test(attrs.ContentType || ''))
      rejectActive();
    if (node.local === 'fldSimple' && externalCode.test(attrs.instr || '')) rejectActive();
    if (
      svg &&
      (node.local === 'script' ||
        node.local === 'foreignObject' ||
        node.local === 'style' ||
        (attrs.href && !attrs.href.startsWith('#')) ||
        Object.entries(attrs).some(([k, v]) => /^on/i.test(k) || /url\s*\(\s*['"]?(?!#)['"]?[^#]/i.test(v)))
    )
      rejectActive();
    if (fieldNodes.has(node.local)) instruction = '';
  });
  const text = (value) => {
    if (instruction !== null) instruction += value;
  };
  parser.on('text', text);
  parser.on('cdata', text);
  parser.on('closetag', (node) => {
    if (fieldNodes.has(node.local)) {
      if (externalCode.test(instruction || '')) rejectActive();
      instruction = null;
    }
  });
  parser.write(xml).close();
}
function validatedPackage(bytes, extension) {
  let sum = 0,
    count = 0;
  const names = new Set();
  const parts = unzipSync(bytes, {
    filter(info) {
      if (
        ++count > 4000 ||
        (sum += info.originalSize) > 120 * 1024 * 1024 ||
        info.originalSize > 48 * 1024 * 1024
      )
        throw Error('This document is too large when expanded.');
      const name = info.name;
      if (/(?:^|\/)\.{1,2}(?:\/|$)|^\/|[:\\\x00-\x1f]/.test(name))
        throw Error('This package contains an unsupported file path.');
      if (name.endsWith('/')) return false;
      const normalized = name.normalize('NFC').toLowerCase();
      if (names.has(normalized)) throw Error('Duplicate entries were found in this package.');
      names.add(normalized);
      if (
        /(?:^|\/)(?:vbaProject\.bin|activex|externalLinks|embeddings|connections\.xml|queryTables|webextensions)(?:\/|$)/i.test(
          name,
        )
      )
        throw Error('Remove macros, linked workbooks, or embedded objects before converting this document.');
      return true;
    },
  });
  if (!parts[formats[extension][0]] || !parts['[Content_Types].xml'])
    throw Error('The selected file does not match the requested Office format.');
  for (const [name, part] of Object.entries(parts)) {
    if (/\.(?:xml|rels|svg)$/i.test(name)) inspectXml(part, name);
  }
  return zipSync(parts, { level: 0 });
}
async function convert(dir, extension, notes) {
  const program = await executable(),
    profile = join(dir, 'profile'),
    out = join(dir, 'out');
  await mkdir(join(profile, 'user'), { recursive: true });
  await mkdir(out);
  const security = {
    MacroSecurityLevel: 3,
    DisableMacrosExecution: true,
    DisableActiveContent: true,
    BlockUntrustedRefererLinks: true,
  };
  const settings = Object.entries(security)
    .map(([key, value]) => '<prop oor:name="' + key + '" oor:op="fuse"><value>' + value + '</value></prop>')
    .join('');
  await writeFile(
    join(profile, 'user', 'registrymodifications.xcu'),
    '<?xml version="1.0"?><oor:items xmlns:oor="http://openoffice.org/2001/registry"><item oor:path="/org.openoffice.Office.Common/Security/Scripting">' +
      settings +
      '</item></oor:items>',
  );
  const filter =
    'pdf:' +
    formats[extension][1] +
    (extension === 'pptx' && notes ? ':{"ExportNotesPages":{"type":"boolean","value":"true"}}' : '');
  const args = [
    '-env:UserInstallation=' + pathToFileURL(profile).href,
    '--headless',
    '--nologo',
    '--nodefault',
    '--nolockcheck',
    '--norestore',
    '--convert-to',
    filter,
    '--outdir',
    out,
    join(dir, 'input.' + extension),
  ];
  await new Promise((ok, fail) => {
    const windows = process.platform === 'win32';
    const child = spawn(program, args, { windowsHide: true, cwd: dir, stdio: 'ignore', detached: !windows });
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      if (windows && child.pid) {
        const taskkill = join(process.env.SystemRoot || 'C:/Windows', 'System32', 'taskkill.exe');
        const cleanup = spawn(taskkill, ['/PID', String(child.pid), '/T', '/F'], {
          windowsHide: true,
          stdio: 'ignore',
        });
        cleanup.once('error', () => child.kill());
      } else if (child.pid) {
        try {
          process.kill(-child.pid, 'SIGKILL');
        } catch {
          child.kill();
        }
      }
    }, 120000);
    child.once('error', (e) => {
      clearTimeout(timer);
      fail(e);
    });
    child.once('exit', (code) => {
      clearTimeout(timer);
      if (timedOut) fail(Error('The office engine exceeded the two-minute limit.'));
      else if (code === 0) ok();
      else fail(Error('The office engine could not open this document.'));
    });
  });
  const outputFile = join(out, 'input.pdf');
  if ((await stat(outputFile)).size > 200 * 1024 * 1024)
    throw Error('The exported PDF exceeds the 200 MiB limit.');
  const pdf = await readFile(outputFile);
  if (pdf.subarray(0, 5).toString() !== '%PDF-')
    throw Error('The office engine did not produce a readable PDF.');
  return pdf;
}
export async function handleOffice(req, res) {
  const route = new URL(req.url, 'http://localhost');
  const match = /^\/_local\/office\/(xlsx|docx|pptx)$/.exec(route.pathname);
  if (!match) return false;
  const send = (status, text) =>
    res
      .writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })
      .end(text);
  if (req.method !== 'POST' || req.headers['x-qilivo-local'] !== '1') {
    send(405, 'Use the local conversion form.');
    return true;
  }
  if (Number(req.headers['content-length'] || 0) > limit) {
    send(413, 'Use an Office file up to 25 MiB.');
    return true;
  }
  if (running >= 2) {
    send(429, 'Two local documents are being converted. Try again shortly.');
    return true;
  }
  running++;
  let dir;
  try {
    const chunks = [];
    let size = 0;
    for await (const piece of req) {
      size += piece.length;
      if (size > limit) throw Error('Use an Office file up to 25 MiB.');
      chunks.push(piece);
    }
    const input = validatedPackage(Buffer.concat(chunks), match[1]);
    dir = await mkdtemp(join(tmpdir(), 'qilivo-office-'));
    await writeFile(join(dir, 'input.' + match[1]), input);
    const pdf = await convert(dir, match[1], route.searchParams.get('notes') === '1');
    res
      .writeHead(200, {
        'Content-Type': 'application/pdf',
        'Cache-Control': 'no-store',
        'Content-Length': pdf.length,
      })
      .end(pdf);
  } catch (e) {
    if (!res.headersSent)
      send(
        422,
        e.code === 'ENOENT'
          ? 'The office engine could not export this document.'
          : String(e.message).slice(0, 400),
      );
  } finally {
    running--;
    if (dir && dir.startsWith(join(tmpdir(), 'qilivo-office-')))
      await rm(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }).catch(() => {});
  }
  return true;
}
