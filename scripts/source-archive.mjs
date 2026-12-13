import { mkdir, copyFile, readFile, writeFile, rename, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { workerLicenseSection, workerSectionTitle } from './worker-licenses.mjs';

// Use an allowlist so the public download never includes local research or secrets.
const destination = 'dist/downloads';
await mkdir(destination, { recursive: true });
await copyFile('node_modules/@fontsource-variable/dm-sans/LICENSE', 'dist/font-license.txt');
const noticesPath = 'dist/third-party-licenses.txt';
const localAssets = ['src/lib/text-eff-license.txt', 'node_modules/heic-to/LICENSE',
  'node_modules/tesseract.js/LICENSE.md', 'node_modules/tesseract.js-core/LICENSE', 'node_modules/pdfjs-dist/LICENSE',
  'src/lib/remaining-media-notices.txt', 'public/remaining-media-models/NOTICE.txt', 'public/remaining-text-models/NOTICES.txt',
  'public/remaining-media-assets/LICENSE_LIBERATION'];
const previous = await readFile(noticesPath, 'utf8');
const marker = '\n\n' + localAssets[0] + '\n';
// Keep the list that Vite wrote and rebuild everything this script adds after it.
const added = [previous.indexOf('\n' + workerSectionTitle + '\n'), previous.indexOf(marker)].filter(index => index >= 0);
const boundary = added.length ? Math.min(...added) : -1;
const bundledNotices = await Promise.all(localAssets.map(async path => '\n\n' + path + '\n' + await readFile(path, 'utf8')));
const listed = boundary < 0 ? previous : previous.slice(0,boundary);
const updated = listed + workerLicenseSection(listed) + bundledNotices.join('');
if (updated !== previous) await writeFile(noticesPath, updated);

const archive = destination + '/qilivo-source.tar.gz';
const temporary = archive + '.' + randomUUID() + '.tmp';
try {
  execFileSync('tar', ['-czf', temporary,
    '--exclude', 'public/share-cards', '--exclude', 'public/pdf-assets', '--exclude', 'public/remaining-text-models', '--exclude', 'public/remaining-media-assets',
    '--exclude', 'public/remaining-media-models/*.tar.gz', '--exclude', 'public/remaining-media-models/*.onnx',
    'LICENSE', 'README.md', 'CONTRIBUTING.md', 'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'astro.config.mjs', 'tsconfig.json',
    'src', 'public', 'scripts', 'tests'], { stdio: 'inherit' });
  await rename(temporary, archive);
} finally {
  await rm(temporary, {force:true});
}
