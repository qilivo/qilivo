import type { MediaOutput } from './media-common';
import { nameStem } from './media-common';

export type Pause = { start: number; end: number };
type Samples = { rate: number; channels: Float32Array[]; length: number };
const rate = 44100;

function readPcmWav(bytes: ArrayBuffer): Samples | null {
  if (bytes.byteLength < 44) return null;
  const view = new DataView(bytes);
  const fourcc = (pos: number) => String.fromCharCode(...new Uint8Array(bytes, pos, 4));
  if (fourcc(0) !== 'RIFF' || fourcc(8) !== 'WAVE') return null;
  let fmt = -1,
    data = -1,
    size = 0;
  for (let pos = 12; pos + 8 <= bytes.byteLength;) {
    const len = view.getUint32(pos + 4, true),
      start = pos + 8;
    if (start + len > bytes.byteLength) throw new Error('The WAV file is incomplete.');
    if (fourcc(pos) === 'fmt ' && len >= 16) fmt = start;
    if (fourcc(pos) === 'data' && data < 0) {
      data = start;
      size = len;
    }
    pos = start + len + (len % 2);
  }
  if (fmt < 0 || data < 0) return null;
  const kind = view.getUint16(fmt, true),
    channels = view.getUint16(fmt + 2, true),
    sourceRate = view.getUint32(fmt + 4, true);
  const stride = view.getUint16(fmt + 12, true),
    bits = view.getUint16(fmt + 14, true);
  if (!((kind === 1 && [8, 16, 24, 32].includes(bits)) || (kind === 3 && bits === 32))) return null;
  if (channels < 1 || channels > 2 || !sourceRate || stride !== (channels * bits) / 8 || size % stride)
    throw new Error('Choose a complete mono or stereo WAV recording.');
  const length = size / stride;
  if (!length || length / sourceRate > 300)
    throw new Error('Choose a recording longer than zero and up to five minutes.');
  const frames = Math.max(1, Math.round((length * rate) / sourceRate)),
    track = allocate(frames, channels, rate);
  const sample = (i: number, ch: number) => {
    const offset = data + i * stride + (ch * bits) / 8;
    if (kind === 3) {
      const n = view.getFloat32(offset, true);
      return Number.isFinite(n) ? n : 0;
    }
    if (bits === 8) return (view.getUint8(offset) - 128) / 128;
    if (bits === 16) return view.getInt16(offset, true) / 32768;
    if (bits === 32) return view.getInt32(offset, true) / 2147483648;
    return (view.getUint16(offset, true) + view.getInt8(offset + 2) * 65536) / 8388608;
  };
  for (let i = 0; i < frames; i++) {
    const t = Math.min(length - 1, (i * sourceRate) / rate),
      left = Math.floor(t),
      right = Math.min(length - 1, left + 1),
      blend = t - left;
    for (let ch = 0; ch < channels; ch++)
      track.channels[ch][i] = sample(left, ch) * (1 - blend) + sample(right, ch) * blend;
  }
  return track;
}

export async function decodeAudio(files: File[], signal: AbortSignal) {
  let ctx: AudioContext | undefined;
  const tracks: Samples[] = [];
  let total = 0;
  try {
    for (const file of files) {
      signal.throwIfAborted();
      const bytes = await file.arrayBuffer();
      let track = readPcmWav(bytes);
      if (!track) {
        let buffer: AudioBuffer;
        try {
          ctx ??= new AudioContext({ sampleRate: rate });
          buffer = await ctx.decodeAudioData(bytes);
        } catch {
          throw new Error('This browser could not decode the audio. Try an uncompressed PCM WAV file.');
        }
        if (buffer.numberOfChannels > 2) throw new Error('Choose a mono or stereo recording.');
        track = {
          rate: buffer.sampleRate,
          channels: Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i)),
          length: buffer.length,
        };
      }
      total += track.length / track.rate;
      if (total > 300) throw new Error('Choose tracks with a combined duration up to five minutes.');
      tracks.push(track);
    }
  } finally {
    await ctx?.close();
  }
  return tracks;
}

export function wav(track: Samples) {
  const dataBytes = track.length * track.channels.length * 2;
  const data = new Uint8Array(44 + dataBytes);
  const view = new DataView(data.buffer);
  function ascii(text: string, offset: number) {
    for (const [i, c] of [...text].entries()) data[offset + i] = c.charCodeAt(0);
  }
  ascii('RIFF', 0);
  view.setUint32(4, 36 + dataBytes, true);
  ascii('WAVEfmt ', 8);
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, track.channels.length, true);
  view.setUint32(24, track.rate, true);
  view.setUint32(28, track.rate * track.channels.length * 2, true);
  view.setUint16(32, track.channels.length * 2, true);
  view.setUint16(34, 16, true);
  ascii('data', 36);
  view.setUint32(40, dataBytes, true);
  let pos = 44;
  for (let i = 0; i < track.length; i++)
    for (const channel of track.channels) {
      const sample = Math.min(1, Math.max(-1, channel[i]));
      view.setInt16(pos, Math.round(sample * (sample < 0 ? 32768 : 32767)), true);
      pos += 2;
    }
  return new Blob([data], { type: 'audio/wav' });
}

function allocate(length: number, channels: number, rate: number): Samples {
  return { length, rate, channels: Array.from({ length: channels }, () => new Float32Array(length)) };
}

export function joinAudio(tracks: Samples[], fadeSeconds: number) {
  if (tracks.length < 2) throw new Error('Choose at least two audio files to join.');
  const channels = Math.max(...tracks.map((t) => t.channels.length));
  const sampleRate = tracks[0].rate;
  const overlap = Math.round(fadeSeconds * sampleRate);
  // Bound each transition to half of each neighbour so two fades never overlap.
  const fades = tracks.map((track, i) =>
    i === 0 ? 0 : Math.min(overlap, Math.floor(track.length / 2), Math.floor(tracks[i - 1].length / 2)),
  );
  const out = allocate(
    tracks.reduce((n, t, i) => n + t.length - fades[i], 0),
    channels,
    sampleRate,
  );
  let pos = 0;
  for (const [index, track] of tracks.entries()) {
    const fade = fades[index];
    pos -= fade;
    for (const [ch, dest] of out.channels.entries()) {
      const source = track.channels[ch] ?? track.channels[0];
      for (let i = 0; i < fade; i++) {
        const weight = (i + 1) / (fade + 1);
        dest[pos + i] = dest[pos + i] * (1 - weight) + source[i] * weight;
      }
      dest.set(source.subarray(fade), pos + fade);
    }
    pos += track.length;
  }
  return out;
}

export function findPauses(track: Samples, thresholdDb: number, seconds: number) {
  const limit = 10 ** (thresholdDb / 10);
  const step = Math.max(1, Math.round(track.rate * 0.01));
  const minLength = Math.ceil(seconds * track.rate);
  const pauses: Pause[] = [];
  let quietStart: number | null = null;
  for (let start = 0; start < track.length; start += step) {
    const end = Math.min(track.length, start + step);
    const quiet = track.channels.every((channel) => {
      let sum = 0;
      for (let i = start; i < end; i++) sum += channel[i] * channel[i];
      return sum / (end - start) <= limit;
    });
    if (quiet && quietStart === null) quietStart = start;
    if (!quiet && quietStart !== null) {
      if (start - quietStart >= minLength) pauses.push({ start: quietStart, end: start });
      quietStart = null;
    }
  }
  if (quietStart !== null && track.length - quietStart >= minLength)
    pauses.push({ start: quietStart, end: track.length });
  return pauses;
}

export function cutPauses(track: Samples, selected: Pause[]) {
  const length = track.length - selected.reduce((sum, p) => sum + p.end - p.start, 0);
  if (!length) throw new Error('The selected pauses cover the entire recording. Keep at least one interval.');
  const out = allocate(length, track.channels.length, track.rate);
  for (const [ch, source] of track.channels.entries()) {
    let read = 0,
      write = 0;
    for (const p of selected) {
      out.channels[ch].set(source.subarray(read, p.start), write);
      write += p.start - read;
      read = p.end;
    }
    out.channels[ch].set(source.subarray(read), write);
  }
  return out;
}

export function audioOutput(track: Samples, file?: File): MediaOutput {
  return {
    blob: wav(track),
    name: file ? nameStem(file) + '-trimmed.wav' : 'joined-audio.wav',
    detail:
      (track.length / track.rate).toFixed(2) +
      ' s · ' +
      track.rate +
      ' Hz · ' +
      (track.channels.length === 1 ? 'mono' : 'stereo') +
      ' · 16-bit PCM',
  };
}

export function sampleAudio(name: string, hz: number): File {
  const track = allocate(16000, 1, 16000);
  for (let i = 0; i < track.length; i++)
    if (i < 4000 || i >= 12000) track.channels[0][i] = Math.sin((2 * Math.PI * hz * i) / track.rate) * 0.2;
  return new File([wav(track)], name, { type: 'audio/wav' });
}
