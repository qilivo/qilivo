import { clearToolResult, reportToolResult } from './support.mjs';
import { toolRun } from './tool-run.mjs';

const tempRank = new Set([68, 69, 99, 108, 120]);
const wordRanks = new Set([62, 103, 117, 118, 177]);
export function initOffice(root) {
  const operation = toolRun();
  const rank = Number(root.dataset.officeNew),
    field = (k) => root.querySelector('[data-office="' + k + '"]');
  const find = (s) => root.querySelector(s),
    upload = field('file'),
    btn = find('[data-office-run]'),
    status = find('[data-office-status]'),
    result = find('[data-office-result]');
  const docView = find('[data-office-doc]'),
    report = find('[data-office-report]'),
    downloads = find('[data-office-downloads]'),
    chapter = field('chapter');
  let files = [],
    seq = 0,
    busy = false,
    urls = [],
    book,
    preview;
  const max = 25 * 1024 * 1024;
  function clean() {
    clearToolResult(root);
    for (const url of urls) URL.revokeObjectURL(url);
    urls = [];
    result.hidden = true;
    docView.hidden = true;
    docView.replaceChildren();
    downloads.replaceChildren();
    report.hidden = true;
    report.textContent = '';
  }
  function validFiles() {
    if (!files.length) throw Error('Choose ' + (upload.multiple ? 'one or more files.' : 'a source file.'));
    if (
      files.length > 25 ||
      files.some((f) => f.size > max) ||
      files.reduce((sum, f) => sum + f.size, 0) > max * 4
    )
      throw Error('Choose up to 25 files of 25 MiB each and 100 MiB total.');
  }
  function values() {
    const opt = {};
    for (const el of root.querySelectorAll('[data-office]'))
      opt[el.dataset.office] = el.type === 'checkbox' ? el.checked : el.value;
    opt.fields = Array.from(root.querySelectorAll('[data-acro]')).map((el) => ({
      name: el.dataset.acro,
      value: el.type === 'checkbox' ? el.checked : el.value,
    }));
    opt.choices = Array.from(root.querySelectorAll('[data-item]:checked'), (el) => el.dataset.item);
    return opt;
  }
  function render(data, focus = true) {
    clean();
    result.hidden = false;
    if (data.html !== undefined) {
      docView.innerHTML = data.html;
      docView.hidden = false;
    }
    if (data.report) {
      report.textContent = data.report;
      report.hidden = false;
    }
    for (const item of data.files || []) {
      const url = URL.createObjectURL(item.blob);
      urls.push(url);
      const a = document.createElement('a');
      a.className = 'button secondary';
      a.href = url;
      a.download = item.name;
      a.textContent = 'Download ' + item.name;
      downloads.append(a);
    }
    status.textContent = 'Ready.';
    if (!downloads.childElementCount) reportToolResult(root);
    if (focus) find('[data-office-heading]').focus();
  }
  function error(e) {
    status.textContent = e instanceof Error ? e.message : 'Could not process the selected file.';
  }
  function invalidate() {
    seq++;
    busy = false;
    btn.disabled = false;
    clean();
    status.textContent = '';
  }
  function ordering() {
    const list = find('[data-office-order]');
    if (!list) return;
    list.replaceChildren();
    files.forEach((f, i) => {
      const li = document.createElement('li');
      li.append(f.name + ' ');
      for (const [delta, label] of [
        [-1, 'Move up'],
        [1, 'Move down'],
      ]) {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = label;
        b.setAttribute('aria-label', label + ' ' + f.name);
        b.disabled = !files[i + delta];
        b.onclick = () => {
          [files[i], files[i + delta]] = [files[i + delta], files[i]];
          invalidate();
          ordering();
          list.children[i + delta].querySelector('button:not(:disabled)')?.focus();
        };
        li.append(b);
      }
      list.append(li);
    });
  }
  async function setup() {
    const token = ++seq;
    operation.cancel();
    clean();
    busy = false;
    btn.disabled = false;
    status.textContent = '';
    book = undefined;
    preview = undefined;
    if (chapter) {
      chapter.replaceChildren();
      find('[data-book-nav]').hidden = true;
    }
    const canvas = find('[data-office-canvas]');
    if (canvas) canvas.hidden = true;
    const fields = find('[data-office-fields]'),
      choices = find('[data-office-choices]');
    fields?.replaceChildren();
    if (choices) {
      choices.querySelectorAll('label').forEach((n) => n.remove());
      choices.hidden = true;
    }
    if (field('review')) field('review').value = '';
    ordering();
    if (rank === 182) {
      const docx = /\.docx$/i.test(files[0]?.name || '');
      root.querySelectorAll('[data-office-pdf]').forEach((el) => (el.hidden = docx));
      find('[data-office-docx]').hidden = !docx;
    }
    if (!files.length) return;
    try {
      validFiles();
      if (!tempRank.has(rank)) return;
      btn.disabled = true;
      status.textContent = 'Reading document…';
      const { pdfSetup } = await import('./remaining-office-pdf.mjs');
      const data = await pdfSetup(rank, files[0]);
      if (token !== seq) return;
      if (data.fields)
        for (const f of data.fields) {
          const label = document.createElement('label');
          if (f.kind === 'unsupported') {
            label.textContent = f.name + ' (unsupported field type)';
            fields.append(label);
            continue;
          }
          const el = document.createElement(f.kind === 'select' ? 'select' : f.multiline && !f.password ? 'textarea' : 'input');
          el.dataset.acro = f.name;
          el.disabled = f.readonly;
          if (f.password) {
            el.type = 'password';
            el.autocomplete = 'new-password';
          }
          if (f.kind === 'checkbox') {
            el.type = 'checkbox';
            el.checked = f.value;
            label.className = 'inline-choice';
            label.append(el, ' ' + f.name);
          } else {
            if (f.kind === 'select')
              el.append(new Option('(empty)', ''), ...f.options.map((v) => new Option(v, v)));
            el.value = f.value;
            label.append(f.name, el);
          }
          fields.append(label);
        }
      if (data.choices) {
        choices.hidden = false;
        for (const c of data.choices) {
          const l = document.createElement('label'),
            el = document.createElement('input');
          el.type = 'checkbox';
          el.dataset.item = c.id;
          el.checked = true;
          l.className = 'inline-choice';
          l.append(el, ' ' + c.label);
          choices.append(l);
        }
        if (!data.choices.length) throw Error('No supported items found in this document.');
      }
      if (data.value !== undefined) field('review').value = data.value;
      status.textContent = 'Document ready for review.';
      btn.disabled = false;
    } catch (e) {
      if (token === seq) {
        error(e);
        btn.disabled = rank !== 99 && rank !== 120;
      }
    }
  }
  upload?.addEventListener('change', () => {
    files = [...upload.files];
    void setup();
  });
  function stored() {
    try {
      const entry = JSON.parse(localStorage.getItem(book.key) || 'null');
      if (!Number.isInteger(entry?.chapter) || entry.chapter < 0 || entry.chapter >= book.count) return null;
      return { chapter:entry.chapter, offset:Number.isFinite(entry.offset) ? Math.max(0,entry.offset) : 0 };
    } catch {
      return null;
    }
  }
  function remember() {
    if (!book || docView.hidden || !field('remember')?.checked) return;
    try {
      localStorage.setItem(
        book.key,
        JSON.stringify({ chapter: chapter.selectedIndex, offset: docView.scrollTop }),
      );
    } catch {}
  }
  function openChapter(index, offset = 0) {
    // Do not keep displaying the preceding chapter if the selected one fails.
    clean();
    const c = book.chapter(index);
    chapter.selectedIndex = index;
    render({ html: c.html, report: c.title }, false);
    docView.scrollTop = offset;
    remember();
  }
  chapter?.addEventListener('change', () => {
    try {
      openChapter(chapter.selectedIndex);
    } catch (e) {
      error(e);
    }
  });
  docView.addEventListener('scroll', remember);
  field('remember')?.addEventListener('change', () => {
    if (!book) return;
    if (field('remember').checked) {
      const old = stored();
      if (old) {
        try {
          openChapter(old.chapter, old.offset);
        } catch (e) {
          error(e);
        }
      } else remember();
    } else
      try {
        localStorage.removeItem(book.key);
      } catch {}
  });
  const canvas = find('[data-office-canvas]');
  function redraw() {
    if (!preview || !canvas) return;
    canvas.width = preview.width;
    canvas.height = preview.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(preview, 0, 0);
    ctx.fillStyle = rank === 178 ? 'rgba(255,210,0,.4)' : 'rgba(15,15,15,.82)';
    ctx.fillRect(
      (Number(field('x').value) * canvas.width) / 100,
      (Number(field('y').value) * canvas.height) / 100,
      (Number(field('width').value) * canvas.width) / 100,
      (Number(field('height').value) * canvas.height) / 100,
    );
    canvas.hidden = false;
  }
  let drag;
  function point(e) {
    const b = canvas.getBoundingClientRect();
    return [
      Math.min(100, Math.max(0, ((e.clientX - b.x) / b.width) * 100)),
      Math.min(100, Math.max(0, ((e.clientY - b.y) / b.height) * 100)),
    ];
  }
  canvas?.addEventListener('pointerdown', (e) => {
    invalidate();
    drag = point(e);
    canvas.setPointerCapture(e.pointerId);
  });
  function updateDrag(e) {
    if (!drag) return;
    const end = point(e);
    // Round the edges outwards in hundredths of a percent so a narrow strip
    // of the selected PDF cannot slip past the mask during rasterization.
    const left = Math.floor(Math.min(drag[0], end[0]) * 100);
    const top = Math.floor(Math.min(drag[1], end[1]) * 100);
    const right = Math.ceil(Math.max(drag[0], end[0]) * 100);
    const bottom = Math.ceil(Math.max(drag[1], end[1]) * 100);
    const a = [left, top, right - left, bottom - top].map((n) => n / 100);
    ['x', 'y', 'width', 'height'].forEach((k, i) => (field(k).value = a[i].toFixed(2)));
    clean();
    redraw();
  }
  canvas?.addEventListener('pointermove', updateDrag);
  canvas?.addEventListener('pointerup', (e) => {
    if (drag && point(e).some((value, i) => value !== drag[i])) updateDrag(e);
    drag = undefined;
  });
  canvas?.addEventListener('pointercancel', () => (drag = undefined));
  find('[data-office-preview]')?.addEventListener('click', async () => {
    if (busy) return;
    const token = ++seq;
    try {
      validFiles();
      const { reader, raster } = await import('./pdf-read.mjs'),
        pdf = await reader(new Uint8Array(await files[0].arrayBuffer()));
      try {
        const n = Number(field('page').value);
        if (!Number.isInteger(n) || n < 1 || n > pdf.numPages)
          throw Error('Choose a page between 1 and ' + pdf.numPages + '.');
        const p = await pdf.getPage(n),
          v = p.getViewport({ scale: 1 });
        const { canvas: image } = await raster(pdf, n, Math.min(1.5, 850 / Math.max(v.width, v.height)));
        if (token === seq) {
          preview = image;
          redraw();
          status.textContent = 'Page preview ready.';
        }
      } finally {
        await pdf.loadingTask.destroy();
      }
    } catch (e) {
      if (token === seq) error(e);
    }
  });
  root.addEventListener('input', (e) => {
    if (e.target === upload || e.target === chapter || e.target === field('remember')) return;
    if (busy || e.target !== field('review')) operation.cancel();
    if (busy) {
      seq++;
      busy = false;
      btn.disabled = false;
    }
    clean();
    status.textContent = '';
    if (e.target === field('page') && canvas) {
      preview = undefined;
      canvas.hidden = true;
    } else redraw();
  });
  async function job(scan = false) {
    if (busy) return;
    const token = ++seq;
    busy = true;
    btn.disabled = true;
    clean();
    const opts = values();
    status.textContent = 'Processing…';
    // A table recognition run completes when the reviewed CSV is ready.
    if (rank === 119 && !scan) operation.resume();
    else operation.start();
    try {
      if (rank !== 61) validFiles();
      let out = {};
      if (rank === 61) {
        const { markdownPreview } = await import('./remaining-office-docs.mjs');
        out = await markdownPreview(opts.source);
      } else if (wordRanks.has(rank)) {
        const { wordOperation } = await import('./remaining-office-docs.mjs');
        out = await wordOperation(rank, files[0]);
      } else if (rank === 80) {
        const { epubBook } = await import('./remaining-office-docs.mjs');
        const read = await epubBook(files[0]);
        if (token !== seq) return;
        book = read;
        chapter.replaceChildren(
          ...Array.from({ length: read.count }, (_, i) => new Option('Chapter ' + (i + 1), String(i))),
        );
        find('[data-book-nav]').hidden = false;
        const old = field('remember').checked && stored();
        openChapter(old?.chapter ?? 0, old?.offset ?? 0);
        operation.success();
        return;
      } else if ([119, 140, 156, 166].includes(rank)) {
        const { inventory, ocrFiles, reviewedTable } = await import('./remaining-office-flows.mjs');
        if (rank === 156 || rank === 166) out = await inventory(files, rank);
        else if (rank === 119 && !scan) out = reviewedTable(opts.review);
        else {
          out = await ocrFiles(rank, files, opts, (s) => {
            if (token === seq) status.textContent = s;
          });
          if (out.review !== undefined) {
            if (token === seq) {
              field('review').value = out.review;
              status.textContent = 'Recognized cells are ready to review.';
              field('review').focus();
            }
            return;
          }
        }
      } else if ([147, 148, 151].includes(rank)) {
        if (!['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname))
          throw Error('Open this tool in the local Qilivo preview to use the LibreOffice helper.');
        const ext = { 147: 'xlsx', 148: 'docx', 151: 'pptx' }[rank];
        const response = await fetch('/_local/office/' + ext + (opts.notes ? '?notes=1' : ''), {
          method: 'POST',
          headers: { 'X-Qilivo-Local': '1', 'Content-Type': 'application/octet-stream' },
          body: files[0],
        });
        if (!response.ok || !response.headers.get('content-type')?.startsWith('application/pdf')) {
          const message = [413, 422, 429].includes(response.status)
            ? await response.text()
            : 'Start the local Qilivo preview with the office helper enabled.';
          throw Error(message);
        }
        out = {
          files: [{ name: files[0].name.replace(/\.[^.]+$/, '') + '.pdf', blob: await response.blob() }],
          report: 'Rendered with LibreOffice on this computer.',
        };
      } else if (rank === 182 && /\.docx$/i.test(files[0].name)) {
        const { docxReleaseText, archive } = await import('./remaining-office-docs.mjs');
        out = docxReleaseText(
          await archive(files[0]),
          opts.terms
            .split(/\r?\n/)
            .map((x) => x.trim())
            .filter(Boolean),
        );
      } else {
        const { pdfOperation } = await import('./remaining-office-pdf.mjs');
        out = await pdfOperation(rank, files, opts);
      }
      if (token !== seq) return;
      render(out);
      operation.success();
    } catch (e) {
      if (token !== seq) return;
      error(e);
      operation.error();
    } finally {
      if (token === seq) {
        busy = false;
        btn.disabled = false;
      }
    }
  }
  find('[data-office-scan]')?.addEventListener('click', () => void job(true));
  btn.addEventListener('click', () => void job());
}
