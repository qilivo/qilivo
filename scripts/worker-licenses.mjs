import { mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';

// Vite lists the licenses of the packages in the page bundles, but it does not look into
// the separate bundles of web workers. Several tools run a library only inside a worker,
// so this plugin records the packages of every worker bundle. After the build,
// scripts/source-archive.mjs adds the ones that the list of Vite does not hold.
export const workerLicensesFile = 'node_modules/.qilivo/worker-licenses.json';

const licenseFiles = [/^license/i, /^licence/i, /^copying/i];
const packages = new Map();
const lookedUp = new Map();

// The package that a module of node_modules belongs to: the nearest folder with a
// package.json that names it. Folders such as dist/esm hold a package.json without a name.
function packageOf(moduleId) {
  for (let dir = path.dirname(moduleId); dir.includes('node_modules'); dir = path.dirname(dir)) {
    if (lookedUp.has(dir)) return lookedUp.get(dir);
    let found;
    try {
      const data = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'));
      if (data.name && data.version) {
        const file = readdirSync(dir).find(name => licenseFiles.some(pattern => pattern.test(name)));
        found = { name: data.name, version: data.version, identifier: typeof data.license === 'string' ? data.license.trim() : '',
          text: file ? readFileSync(path.join(dir, file), 'utf8').trim() : '' };
      }
    } catch { /* No package.json in this folder: look one level up. */ }
    if (found) { lookedUp.set(dir, found); return found; }
    if (path.basename(dir) === 'node_modules') break;
  }
}

export function workerLicenses() {
  return {
    name: 'qilivo-worker-licenses',
    generateBundle(_, bundle) {
      for (const chunk of Object.values(bundle)) {
        if (chunk.type !== 'chunk') continue;
        for (const moduleId of chunk.moduleIds) {
          const file = moduleId.split('?')[0].replaceAll('\\', '/');
          if (file.startsWith('\0') || !file.includes('/node_modules/')) continue;
          const entry = packageOf(file);
          if (entry) packages.set(entry.name + '@' + entry.version, entry);
        }
      }
      // Each worker is a bundle of its own; the file always holds every worker seen so far.
      mkdirSync(path.dirname(workerLicensesFile), { recursive: true });
      const sorted = [...packages.keys()].sort().map(key => packages.get(key));
      writeFileSync(workerLicensesFile, JSON.stringify(sorted, null, 2));
    },
  };
}

// The section for the license file: the worker packages that the given text does not list yet.
export const workerSectionTitle = '# Licenses of libraries that run in web workers';
export function workerLicenseSection(listed) {
  if (!existsSync(workerLicensesFile)) return '';
  const missing = JSON.parse(readFileSync(workerLicensesFile, 'utf8'))
    .filter(entry => !listed.includes('\n## ' + entry.name + ' - ' + entry.version + (entry.identifier ? ' (' + entry.identifier + ')' : '') + '\n'));
  if (!missing.length) return '';
  return '\n' + workerSectionTitle + '\n\nThe following libraries are bundled into web workers:\n' +
    missing.map(entry => '\n## ' + entry.name + ' - ' + entry.version + (entry.identifier ? ' (' + entry.identifier + ')' : '') + '\n' +
      (entry.text ? '\n' + entry.text + '\n' : '')).join('');
}
