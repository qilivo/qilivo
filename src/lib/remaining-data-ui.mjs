import { configs } from './remaining-data-config.mjs';
import { clearToolResult, reportToolResult } from './support.mjs';
import { toolRun } from './tool-run.mjs';
import { digest, readBytes, signatureOp, encryptFile, decryptFile } from './remaining-data-crypto.mjs';

export function initDataTool(root) {
  const operation = toolRun();
  const rank = Number(root.dataset.extraRank),
    cfg = configs[rank],
    el = (s) => root.querySelector(s);
  const get = (k) => el('[data-field="' + k + '"]'),
    status = el('[data-extra-status]'),
    result = el('[data-extra-result]'),
    preview = el('[data-extra-preview]'),
    links = el('[data-extra-files]'),
    picker = el('[data-entry-list]'),
    items = el('[data-entries]');
  let version = 0,
    entries = [],
    urls = [],
    currentRead = 0;
  function clearResult() {
    clearToolResult(root);
    version++;
    urls.forEach((u) => URL.revokeObjectURL(u));
    urls = [];
    result.hidden = true;
    preview.textContent = '';
    links.replaceChildren();
    status.textContent = '';
  }
  function clear() {
    operation.cancel();
    clearResult();
    entries = [];
    items.replaceChildren();
    picker.hidden = true;
  }
  root.addEventListener('input', (e) => {
    // Discard the old download but preserve the list and the new selection.
    if (e.target.closest('[data-entry-list]')) return clearResult();
    if (e.target.matches('[data-field]')) {
      currentRead++;
      clear();
    }
  });
  for (const input of root.querySelectorAll('[data-load]'))
    input.addEventListener('change', async () => {
      const f = input.files[0];
      if (!f) return;
      clear();
      get(input.dataset.load).value = '';
      const token = ++currentRead;
      try {
        if (f.size > 5_000_000) throw new Error('Choose a UTF-8 file up to 5 MB.');
        const s = new TextDecoder('utf-8', { fatal: true }).decode(await f.arrayBuffer());
        if (token === currentRead) {
          get(input.dataset.load).value = s;
          status.textContent = f.name + ' loaded.';
        }
      } catch {
        if (token === currentRead) status.textContent = 'Choose a valid UTF-8 file up to 5 MB.';
      }
    });
  el('[data-demo]')?.addEventListener('click', () => {
    currentRead++;
    clear();
    for (const [k, v] of Object.entries(cfg.example)) get(k).value = v;
    status.textContent = 'Example loaded.';
  });
  function values() {
    return Object.fromEntries(
      cfg.fields.map((f) => {
        const e = get(f.key);
        return [
          f.key,
          e.type === 'file'
            ? e.multiple
              ? Array.from(e.files)
              : e.files[0]
            : e.type === 'checkbox'
              ? e.checked
              : e.value,
        ];
      }),
    );
  }
  function display(out) {
    urls.forEach((u) => URL.revokeObjectURL(u));
    urls = [];
    links.replaceChildren();
    const summary = out.preview ?? out.files?.[0]?.text ?? '';
    preview.textContent =
      summary.slice(0, 5000) + (summary.length > 5000 ? '\n… (full result in download)' : '');
    preview.hidden = !summary;
    for (const f of out.files || []) {
      const a = document.createElement('a');
      a.className = 'button secondary';
      a.download = f.name;
      a.textContent = 'Download ' + f.name;
      const url = URL.createObjectURL(f.blob ?? new Blob([f.text], { type: f.type || 'text/plain' }));
      urls.push(url);
      a.href = url;
      links.append(a);
    }
    result.hidden = !summary && !links.childElementCount;
    status.textContent = out.summary;
    if (!links.childElementCount) reportToolResult(root);
    operation.success();
  }
  function entrySelection(list) {
    entries = list;
    items.replaceChildren();
    list.forEach((entry, i) => {
      const label = document.createElement('label'),
        box = document.createElement('input');
      box.type = 'checkbox';
      box.value = String(i);
      box.checked = true;
      label.className = 'inline-choice';
      label.append(box, ' ' + entry.name + ' (' + entry.bytes.length + ' bytes)');
      items.append(label);
    });
    picker.hidden = false;
    status.textContent = list.length + ' files found. Choose which files to save.';
  }
  el('[data-extract]').addEventListener('click', async () => {
    clearResult();
    const token = version;
    operation.resume();
    try {
      const selected = Array.from(
        items.querySelectorAll('input:checked'),
        (box) => entries[Number(box.value)],
      );
      if (!selected.length) throw new Error('Select at least one file.');
      const { packed } = await import('./remaining-data-archive.mjs');
      if (token !== version) return;
      display({
        summary: selected.length + ' files ready.',
        files:
          selected.length === 1
            ? [{ name: selected[0].name.split('/').pop(), blob: new Blob([selected[0].bytes]) }]
            : [packed(selected, 'selected.zip')],
      });
    } catch (e) {
      if (token !== version) return;
      status.textContent = e.message;
      operation.error();
    }
  });
  el('[data-process]').addEventListener('click', async () => {
    currentRead++;
    clear();
    const token = version,
      v = values();
    status.textContent = 'Processing…';
    operation.start();
    try {
      let out;
      if ([77, 105, 122, 174].includes(rank)) {
        const { openArchive, packed, archiveReport } = await import('./remaining-data-archive.mjs');
        if (rank === 122) {
          const list = [...v.files, ...v.folder];
          if (list.length > 500 || list.reduce((n, f) => n + f.size, 0) > 64 * 1024 * 1024)
            throw new Error('Choose up to 500 files and 64 MiB in total.');
          const records = [];
          for (const f of list)
            records.push({ name: f.webkitRelativePath || f.name, bytes: await readBytes(f) });
          out = { summary: records.length + ' files archived.', files: [packed(records)] };
        } else {
          const list = await openArchive(v.file, rank);
          if (token !== version) return;
          if (rank !== 174) {
            entrySelection(list);
            return;
          }
          out = {
            summary: list.length + ' files inspected.',
            files: [
              { name: 'archive-listing.json', text: await archiveReport(list), type: 'application/json' },
            ],
          };
        }
      } else if (rank === 102) {
        const value = await digest(await readBytes(v.file), v.algorithm),
          expected = v.expected.trim().toLowerCase();
        if (expected && !new RegExp('^[0-9a-f]{' + value.length + '}$').test(expected))
          throw new Error('Enter a complete hexadecimal digest for ' + v.algorithm + '.');
        out = {
          summary: expected
            ? expected === value
              ? 'Checksums match.'
              : 'Checksums differ.'
            : 'Checksum ready.',
          files: [{ name: 'checksum.txt', text: value }],
        };
      } else if (rank === 145 || rank === 146) {
        if (rank === 145 && v.password !== v.confirm) throw new Error('Passwords do not match.');
        out = {
          summary: rank === 145 ? 'Encrypted file ready.' : 'File authenticated and decrypted.',
          files: [await (rank === 145 ? encryptFile : decryptFile)(v.file, v.password)],
        };
      } else if (rank === 150 || rank === 165) {
        if (rank === 165 && !v.signature) throw new Error('Choose the detached signature file.');
        const signed = await signatureOp(v.file, v.pem, v.scheme, v.signature);
        out =
          rank === 150
            ? { summary: 'Detached signature ready.', files: [signed] }
            : {
                summary: signed
                  ? 'Signature verified. The file matches this key.'
                  : 'Signature mismatch. Check the file, key and signature.',
              };
      } else if (rank === 186) {
        if (!['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname))
          throw new Error('Open the Qilivo local preview on your computer to run the link checker.');
        const address = new URL(v.url);
        if (!['https:', 'http:'].includes(address.protocol)) throw new Error('Enter an HTTP or HTTPS URL.');
        if (address.username || address.password) throw new Error('Enter a page URL without sign-in credentials.');
        address.hash = '';
        const response = await fetch('/_local/links', {
          method: 'POST',
          headers: { 'X-Qilivo-Local': '1', 'Content-Type': 'text/plain' },
          body: address.href,
        });
        if (!response.ok)
          throw new Error(
            response.status === 404 || response.status === 405
              ? 'Run pnpm preview from the Qilivo source folder to start the local helper.'
              : (await response.text()).slice(0, 350),
          );
        const report = await response.json();
        out = {
          summary:
            report.results.length +
            ' of ' +
            report.uniqueSameSiteLinks +
            ' links checked or reported. ' +
            report.results.filter((r) => r.outcome === 'Broken').length +
            ' confirmed broken.',
          files: [
            { name: 'link-report.json', type: 'application/json', text: JSON.stringify(report, null, 2) },
          ],
        };
      } else if ([106, 167, 168, 169, 170, 171].includes(rank)) {
        out = (await import('./remaining-data-privacy.mjs')).privacyOperation(rank, v);
      } else {
        out = await (await import('./remaining-data-csv.mjs')).csvOperation(rank, v);
        if (out.zip) {
          const { packed } = await import('./remaining-data-archive.mjs');
          const preview = out.files[0]?.text;
          out = {
            ...out,
            preview,
            files: [
              packed(
                out.files.map((f) => ({ name: f.name, bytes: new TextEncoder().encode(f.text) })),
                'csv-parts.zip',
              ),
            ],
          };
        }
      }
      if (token === version) display(out);
    } catch (e) {
      if (token !== version) return;
      status.textContent = e?.message || 'Unable to process this input.';
      operation.error();
    }
  });
}
