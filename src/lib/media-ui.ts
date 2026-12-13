import { canvasBlob, makeCanvas, numeric, type MediaOutput } from './media-common';
import { mediaOptions } from './media-options';
import heicSample from './media-samples/sample.heic?url';
import avifSample from './media-samples/sample.avif?url';
import webpSample from './media-samples/sample.webp?url';
import videoSample from './media-samples/sample.mp4?url';
import type { decodeAudio, Pause } from './media-audio';
import { clearToolResult, reportToolResult } from './support.mjs';
import { toolRun } from './tool-run.mjs';

async function examples(rank: number) {
  if (rank === 32 || rank === 55) {
    const { sampleAudio } = await import('./media-audio');
    const first = sampleAudio('first-tone.wav', 440);
    return rank === 32 ? [first, sampleAudio('second-tone.wav', 660)] : [first];
  }
  if (rank === 9)
    return [
      new File(
        [
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 48"><rect width="64" height="48" fill="#476658"/><circle cx="32" cy="24" r="15" fill="#efa789"/></svg>',
        ],
        'sample.svg',
        { type: 'image/svg+xml' },
      ),
    ];
  const assets: Record<number, [string, string, string]> = {
    31: [avifSample, 'sample.avif', 'image/avif'],
    39: [videoSample, 'sample.mp4', 'video/mp4'],
    45: [heicSample, 'sample.heic', 'image/heic'],
    50: [webpSample, 'sample.webp', 'image/webp'],
  };
  if (assets[rank]) {
    const [url, name, type] = assets[rank];
    const response = await fetch(url);
    if (!response.ok) throw new Error('The example could not be opened. Choose a local file.');
    return [new File([await response.blob()], name, { type })];
  }
  const type = [48, 52].includes(rank) ? 'image/jpeg' : 'image/png';
  const batch = mediaOptions[rank].multi;
  const files: File[] = [];
  for (let i = 0; i < (batch ? 2 : 1); i++) {
    const canvas = makeCanvas(64, 48);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = i ? '#813f35' : '#476658';
    ctx.fillRect(0, 0, 48, 48);
    ctx.fillStyle = '#efa789';
    ctx.fillRect(12, 10, 28, 22);
    files.push(
      new File(
        [await canvasBlob(canvas, type)],
        'sample-' + (i + 1) + (type === 'image/jpeg' ? '.jpg' : '.png'),
        { type },
      ),
    );
  }
  return files;
}

export function initialiseMedia(form: HTMLFormElement) {
  const operation = toolRun();
  const rank = Number(form.dataset.mediaTool);
  const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement;
  const get = <T extends HTMLElement>(selector: string) => form.querySelector<T>(selector)!;
  const filesInput = field('files'),
    status = get('[data-media-status]'),
    results = get('[data-media-results]');
  const run = get<HTMLButtonElement>('[data-media-run]'),
    cancel = get<HTMLButtonElement>('[data-media-cancel]');
  const order = get('[data-media-order]'),
    review = form.querySelector<HTMLElement>('[data-pauses]');
  const urls: string[] = [];
  let files: File[] = [];
  let reviewUrl: string | undefined;
  let active: AbortController | null = null;
  let analysis: { track: Awaited<ReturnType<typeof decodeAudio>>[number]; pauses: Pause[] } | null = null;
  const url = (blob: Blob) => {
    const value = URL.createObjectURL(blob);
    urls.push(value);
    return value;
  };
  function clearOutputs() {
    clearToolResult(form);
    results.replaceChildren();
    for (const item of urls) URL.revokeObjectURL(item);
    urls.length = 0;
  }
  function reset() {
    operation.cancel();
    active?.abort();
    active = null;
    run.disabled = false;
    cancel.hidden = true;
    if (review) {
      const audio = review.querySelector('audio')!;
      audio.pause();
      audio.removeAttribute('src');
      review.hidden = true;
    }
    if (reviewUrl) URL.revokeObjectURL(reviewUrl);
    reviewUrl = undefined;
    analysis = null;
    clearOutputs();
    status.textContent = '';
  }
  function listOrder() {
    order.replaceChildren();
    order.hidden = files.length === 0;
    files.forEach((file, index) => {
      const li = document.createElement('li');
      li.append(file.name);
      if (files.length > 1) {
        const controls = document.createElement('div');
        controls.className = 'file-order-actions';
        for (const [direction, step] of [
          ['earlier', -1],
          ['later', 1],
        ] as const) {
          const button = document.createElement('button');
          button.type = 'button';
          button.textContent = 'Move ' + direction;
          button.setAttribute('aria-label', 'Move ' + file.name + ' ' + direction);
          const next = index + step;
          button.disabled = next < 0 || next >= files.length;
          button.onclick = () => {
            reset();
            [files[index], files[next]] = [files[next], files[index]];
            listOrder();
            const target = order.children[next].querySelector('button:not(:disabled)') as HTMLButtonElement;
            target?.focus();
          };
          controls.append(button);
        }
        li.append(controls);
      }
      order.append(li);
    });
  }
  function link(blob: Blob, name: string, label: string) {
    const a = document.createElement('a');
    a.href = url(blob);
    a.download = name;
    a.textContent = label;
    a.className = 'button';
    return a;
  }
  async function show(outputs: MediaOutput[], signal: AbortSignal) {
    let batch: Blob | undefined;
    if (outputs.length > 1) {
      const { zipSync } = await import('fflate');
      const contents: Record<string, Uint8Array> = {};
      for (const [i, o] of outputs.entries())
        contents[i + 1 + '-' + o.name] = new Uint8Array(await o.blob.arrayBuffer());
      batch = new Blob([zipSync(contents, { level: 0 })], { type: 'application/zip' });
    }
    signal.throwIfAborted();
    clearOutputs();
    if (batch) results.append(link(batch, 'qilivo-results.zip', 'Download all as ZIP'));
    for (const o of outputs) {
      const card = document.createElement('section');
      card.className = 'output-card';
      const title = document.createElement('h2');
      title.textContent = o.name;
      const detail = document.createElement('p');
      detail.textContent = o.detail;
      card.append(title, detail);
      if (o.colors) {
        const list = document.createElement('ul');
        list.className = 'palette';
        for (const color of o.colors) {
          const li = document.createElement('li'),
            swatch = document.createElement('span');
          swatch.className = 'swatch';
          swatch.style.backgroundColor = color;
          li.append(swatch, color);
          list.append(li);
        }
        card.append(list);
      }
      if (o.blob.type.startsWith('image/')) {
        const previews = document.createElement('div');
        previews.className = 'media-preview';
        for (const [blob, label] of [
          [o.before, 'Original'],
          [o.blob, 'Output'],
        ] as const) {
          if (!blob) continue;
          const fig = document.createElement('figure'),
            image = new Image(),
            cap = document.createElement('figcaption');
          image.src = url(blob);
          image.alt = label + ' image preview';
          cap.textContent = label;
          fig.append(image, cap);
          if (o.before) {
            const details = document.createElement('details'),
              toggle = document.createElement('summary'),
              area = document.createElement('div');
            const full = new Image();
            toggle.textContent = 'Inspect ' + label.toLowerCase() + ' at full size';
            area.className = 'full-preview';
            area.tabIndex = 0;
            area.setAttribute('role', 'region');
            area.setAttribute('aria-label', label + ' image at full size');
            full.src = image.src;
            full.alt = label + ' at its pixel dimensions';
            area.append(full);
            details.append(toggle, area);
            fig.append(details);
          }
          previews.append(fig);
        }
        card.append(previews);
      } else if (o.blob.type.startsWith('audio/') || o.blob.type.startsWith('video/')) {
        const player = document.createElement(o.blob.type.startsWith('audio/') ? 'audio' : 'video');
        player.controls = true;
        player.preload = 'metadata';
        player.setAttribute('aria-label', 'Preview ' + o.name);
        player.src = url(o.blob);
        card.append(player);
      }
      card.append(link(o.blob, o.name, 'Download ' + o.name));
      results.append(card);
    }
    status.textContent = outputs.length === 1 ? 'Your file is ready.' : outputs.length + ' files are ready.';
  }
  function checkFiles() {
    if (!files.length) throw new Error('Choose a file or try the example.');
    const limit = rank === 39 ? 64 : 32;
    if (
      files.length > 8 ||
      files.some((f) => f.size > limit * 1024 * 1024) ||
      files.reduce((n, f) => n + f.size, 0) > 64 * 1024 * 1024
    )
      throw new Error('The selection exceeds the file or size limit shown above.');
  }
  async function process() {
    reset();
    const job = new AbortController();
    active = job;
    run.disabled = true;
    cancel.hidden = false;
    operation.start();
    try {
      checkFiles();
      status.textContent = 'Processing on your device…';
      const values = Object.fromEntries(
        [...new FormData(form)].filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
      );
      if (rank === 32 || rank === 55) {
        const { audioOutput, decodeAudio, findPauses, joinAudio } = await import('./media-audio');
        const tracks = await decodeAudio(files, job.signal);
        job.signal.throwIfAborted();
        if (rank === 32) {
          await show(
            [audioOutput(joinAudio(tracks, numeric(values.fade, 'the crossfade', 0, 10)))],
            job.signal,
          );
        } else {
          const track = tracks[0],
            threshold = numeric(values.threshold, 'the threshold', -90, 0),
            min = numeric(values.minimum, 'the shortest pause', 0.05, 60);
          const pauses = findPauses(track, threshold, min);
          if (!pauses.length) {
            status.textContent = 'No silent intervals met these settings.';
            reportToolResult(form);
            operation.success();
            return;
          }
          analysis = { track, pauses };
          const options = get('[data-intervals]');
          options.replaceChildren();
          for (const [i, p] of pauses.entries()) {
            const label = document.createElement('label'),
              box = document.createElement('input');
            box.type = 'checkbox';
            box.checked = true;
            box.value = String(i);
            label.append(
              box,
              (p.start / track.rate).toFixed(2) + ' to ' + (p.end / track.rate).toFixed(2) + ' seconds',
            );
            options.append(label);
          }
          reviewUrl = URL.createObjectURL(files[0]);
          review!.querySelector('audio')!.src = reviewUrl;
          review!.hidden = false;
          status.textContent =
            pauses.length +
            ' silent interval' +
            (pauses.length === 1 ? '' : 's') +
            ' found. Review the selection before exporting.';
          return;
        }
      } else if (rank === 39) {
        const { muteVideo } = await import('./media-video');
        await show([await muteVideo(files[0], job.signal)], job.signal);
      } else {
        const { processImages } = await import('./media-images');
        const logo = field('logo')?.files?.[0];
        if (logo && logo.size > 16 * 1024 * 1024) throw new Error('Choose a logo up to 16 MiB.');
        await show(await processImages(rank, files, values, logo, job.signal), job.signal);
      }
      if (!job.signal.aborted) operation.success();
    } catch (e) {
      if (!job.signal.aborted) {
        status.textContent = e instanceof Error ? e.message : 'The file could not be processed.';
        operation.error();
      }
    } finally {
      if (active === job) {
        active = null;
        run.disabled = false;
        cancel.hidden = true;
      }
    }
  }
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void process();
  });
  form.addEventListener('input', (event) => {
    if (review?.contains(event.target as Node)) {
      active?.abort();
      active = null;
      clearOutputs();
      status.textContent = 'Selection updated.';
      return;
    }
    reset();
    if (field('proportional')) field('height').disabled = field('proportional').checked;
  });
  filesInput.addEventListener('change', () => {
    reset();
    files = Array.from(filesInput.files ?? []);
    listOrder();
  });
  get('[data-media-example]').addEventListener('click', async () => {
    reset();
    const job = new AbortController();
    active = job;
    try {
      const samples = await examples(rank);
      if (active !== job) return;
      files = samples;
      filesInput.value = '';
      listOrder();
      await process();
    } catch (e) {
      if (!job.signal.aborted)
        status.textContent = e instanceof Error ? e.message : 'Could not open the example.';
    }
  });
  cancel.addEventListener('click', () => {
    reset();
    status.textContent = 'Processing cancelled.';
    run.focus();
  });
  review?.querySelector('[data-cut]')?.addEventListener('click', async () => {
    if (!analysis) return;
    const job = new AbortController();
    active?.abort();
    active = job;
    operation.resume();
    try {
      const { audioOutput, cutPauses } = await import('./media-audio');
      job.signal.throwIfAborted();
      const selected = Array.from(review.querySelectorAll<HTMLInputElement>('input:checked')).map(
        (box) => analysis!.pauses[Number(box.value)],
      );
      await show([audioOutput(cutPauses(analysis!.track, selected), files[0])], job.signal);
      if (!job.signal.aborted) operation.success();
    } catch (e) {
      if (!job.signal.aborted) {
        status.textContent = e instanceof Error ? e.message : 'Could not export the selection.';
        operation.error();
      }
    } finally {
      if (active === job) active = null;
    }
  });
}
