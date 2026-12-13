import {
  BlobSource,
  BufferTarget,
  Conversion,
  Input,
  MP4,
  Mp4OutputFormat,
  Output,
  WEBM,
  WebMOutputFormat,
} from 'mediabunny';
import { nameStem, type MediaOutput } from './media-common';

export async function muteVideo(file: File, signal: AbortSignal): Promise<MediaOutput> {
  const input = new Input({ source: new BlobSource(file), formats: [MP4, WEBM] });
  try {
    const isMp4 = (await input.getFormat()) === MP4;
    const videos = await input.getVideoTracks();
    if (!videos.length) throw new Error('Choose an MP4 or WebM file containing a video track.');
    const audioCount = (await input.getAudioTracks()).length;
    const target = new BufferTarget();
    const output = new Output({ target, format: isMp4 ? new Mp4OutputFormat() : new WebMOutputFormat() });
    const task = await Conversion.init({
      input,
      output,
      audio: { discard: true },
      copy: { mode: 'forced' },
      showWarnings: false,
    });
    if (
      !task.isValid ||
      task.discardedTracks.some((item) => videos.includes(item.track as (typeof videos)[number]))
    )
      throw new Error('This video codec cannot be copied into the output container.');
    signal.throwIfAborted();
    const cancel = () => {
      void task.cancel().catch(() => {});
    };
    signal.addEventListener('abort', cancel, { once: true });
    try {
      await task.execute();
    } finally {
      signal.removeEventListener('abort', cancel);
    }
    const blob = new Blob([target.buffer!], { type: isMp4 ? 'video/mp4' : 'video/webm' });
    const verification = new Input({ source: new BlobSource(blob), formats: [MP4, WEBM] });
    try {
      if (
        (await verification.getAudioTracks()).length ||
        (await verification.getVideoTracks()).length !== videos.length
      )
        throw new Error('The saved video could not be verified.');
    } finally {
      verification.dispose();
    }
    return {
      blob,
      name: nameStem(file) + '-silent.' + (isMp4 ? 'mp4' : 'webm'),
      detail:
        audioCount +
        ' audio track' +
        (audioCount === 1 ? '' : 's') +
        ' in the original. Verified 0 audio tracks in the copy.',
    };
  } finally {
    input.dispose();
  }
}
