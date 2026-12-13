import { formatXml } from './text-xml';
import { clearToolResult, reportToolResult } from './support.mjs';
import { toolRun } from './tool-run.mjs';
import { redact } from './text-operations.mjs';
import type { Candidate, Outcome, Values } from './text-worker-utils';
type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

function taskWorker(rank:number) {
  switch (rank) {
    case 10: return new Worker(new URL('./text-sql.worker.ts',import.meta.url), {type:'module'});
    case 12: return new Worker(new URL('./text-cert.worker.ts',import.meta.url), {type:'module'});
    case 15: return new Worker(new URL('./text-phrase.worker.ts',import.meta.url), {type:'module'});
    case 16: return new Worker(new URL('./text-strength.worker.ts',import.meta.url), {type:'module'});
    case 47: return new Worker(new URL('./text-schema.worker.ts',import.meta.url), {type:'module'});
    default: return new Worker(new URL('./text-engine.worker.ts',import.meta.url), {type:'module'});
  }
}

export function attachTextTool(root:HTMLElement) {
  const operation = toolRun();
  const rank = Number(root.dataset.textRank);
  const get = <T extends HTMLElement>(selector:string) => root.querySelector<T>(selector)!;
  const form = get<HTMLFormElement>('form');
  const fields = [...form.querySelectorAll<Control>('[data-key]')];
  const run = get<HTMLButtonElement>('[data-run]');
  const clear = get<HTMLButtonElement>('[data-clear]');
  const cancel = get<HTMLButtonElement>('[data-cancel]');
  const status = get('[data-text-status]');
  const panel = get('[data-text-result]');
  const output = get('[data-output]');
  const download = root.querySelector<HTMLAnchorElement>('[data-download]');
  const review = get('[data-pii-panel]');
  const list = get('[data-pii-list]');
  const example = root.querySelector<HTMLButtonElement>('[data-example-values]');
  let worker:Worker | undefined;
  let url:string | undefined, timer:number | undefined;
  let serial = 0, running = false;
  let findings:Candidate[] = [];

  function hideOutput() {
    clearToolResult(root);
    panel.hidden = true;
    output.textContent = '';
    if (url) URL.revokeObjectURL(url);
    url = undefined;
    download?.removeAttribute('href');
  }
  function finish() {
    running = false;
    if (worker) { worker.onmessage = null; worker.onerror = null; }
    clearTimeout(timer);
    cancel.hidden = true;
    run.disabled = false;
  }
  function reset() {
    operation.cancel();
    serial++;
    if (running) { worker?.terminate(); worker = undefined; }
    finish();
    hideOutput();
    review.hidden = true;
    list.replaceChildren();
    findings = [];
    status.textContent = '';
  }
  function showText(text:string) {
    hideOutput();
    output.textContent = text;
    if (download) {
      url = URL.createObjectURL(new Blob([text], {type:'text/plain;charset=utf-8'}));
      download.href = url;
    }
    panel.hidden = false;
    status.textContent = 'Result ready.';
    if (!download) reportToolResult(root);
    get('#text-result-title').focus();
    operation.success();
  }
  function showResult(result:Outcome, input:string) {
    if (!result.candidates) { showText(result.text ?? ''); return; }
    findings = result.candidates;
    const fragment = document.createDocumentFragment();
    for (const [i, match] of findings.entries()) {
      const label = document.createElement('label');
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.value = String(i);
      checkbox.checked = true;
      label.append(checkbox, match.type + ': ' + input.slice(match.start, match.end));
      fragment.append(label);
    }
    list.replaceChildren(fragment);
    review.hidden = false;
    status.textContent = findings.length ? findings.length + ' possible identifiers found. Review each selection.' : 'No matches in the supported categories. Review the text manually.';
  }
  form.addEventListener('submit', async event => {
    event.preventDefault();
    reset();
    const current = serial;
    running = true;
    run.disabled = true;
    clear.hidden = false;
    cancel.hidden = false;
    status.textContent = 'Working…';
    operation.start();
    try {
      const values:Values = {};
      for (const field of fields) {
        const key = field.dataset.key!;
        if (field instanceof HTMLInputElement && field.type === 'checkbox') values[key] = field.checked;
        else if (field instanceof HTMLInputElement && field.type === 'file') {
          const file = field.files?.[0];
          if (file && file.size > 1_048_576) throw new Error('Choose a certificate of 1 MiB or smaller.');
          if (file) values[key] = await file.arrayBuffer();
        } else values[key] = field.value;
      }
      if (current !== serial) return;
      if (rank === 43) { const text = formatXml(values.input); finish(); showText(text); return; }
      worker ??= taskWorker(rank);
      worker.onmessage = event => {
        if (current !== serial) return;
        finish();
        if (event.data.error) {
          status.textContent = event.data.error;
          operation.error();
        } else showResult(event.data.result, values.input);
      };
      worker.onerror = event => {
        event.preventDefault();
        if (current !== serial) return;
        worker?.terminate();
        worker = undefined;
        finish();
        status.textContent = 'The tool could not complete this operation. Try again with a smaller input.';
        operation.error();
      };
      timer = window.setTimeout(() => {
        if (current !== serial) return;
        operation.error();
        reset();
        status.textContent = 'Processing took too long. Try a smaller or simpler input.';
      }, 20_000);
      worker.postMessage({rank,values});
    } catch (err) {
      if (current !== serial) return;
      finish();
      status.textContent = err instanceof Error ? err.message : 'Check your input and try again.';
      operation.error();
    }
  });
  form.addEventListener('input', () => { reset(); clear.hidden = false; if (example) example.hidden = true; });
  cancel.addEventListener('click', () => { reset(); status.textContent = 'Operation cancelled.'; run.focus(); });
  clear.addEventListener('click', () => {
    reset(); form.reset(); clear.hidden = true;
    if (example) example.hidden = false;
    fields[0]?.focus();
    status.textContent = 'Cleared.';
  });
  example?.addEventListener('click', () => {
    const fixture = JSON.parse(example.dataset.exampleValues!);
    for (const field of fields) if (Object.hasOwn(fixture,field.dataset.key!)) field.value = fixture[field.dataset.key!];
    example.hidden = true;
    form.requestSubmit();
  });
  review.addEventListener('change', hideOutput);
  get('[data-apply]').addEventListener('click', () => {
    operation.resume();
    const selected = [...list.querySelectorAll<HTMLInputElement>('input:checked')].map(node => findings[Number(node.value)]);
    showText(redact(get<HTMLTextAreaElement>('#text-input').value, selected));
  });
  if (rank !== 43) {
    try { worker = taskWorker(rank); }
    catch { /* A later run can retry when workers are available. */ }
  }
  run.disabled = false;
}
