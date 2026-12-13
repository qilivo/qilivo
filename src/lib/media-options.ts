type Config = { accept: string; formats: string; action: string; multi?: boolean };
const raster = { accept: 'image/png,image/jpeg,image/webp,image/avif', formats: 'JPEG, PNG, WebP or AVIF' };
const audio = {
  accept: 'audio/*,.wav,.mp3,.m4a,.ogg,.flac',
  formats: 'WAV or another audio format your browser can decode. Mono or stereo, up to five minutes combined',
};
export const mediaOptions: Record<number, Config> = {
  5: { ...raster, action: 'Resize images', multi: true },
  9: {
    accept: '.svg,image/svg+xml',
    formats: 'Standalone SVG, up to 1 MiB. Use paths, shapes and presentation attributes',
    action: 'Render PNG',
  },
  20: { accept: 'image/png', formats: 'PNG', action: 'Convert to JPEG' },
  21: { ...raster, action: 'Compress image' },
  22: { ...raster, action: 'Apply watermark', multi: true },
  31: { accept: 'image/avif,.avif', formats: 'Still AVIF', action: 'Convert to JPEG' },
  32: { ...audio, action: 'Merge audio', multi: true },
  34: { ...raster, action: 'Extract palette' },
  39: {
    accept: 'video/mp4,video/webm,.mp4,.webm',
    formats: 'MP4 or WebM with a video track, up to 64 MiB',
    action: 'Remove audio',
  },
  45: {
    accept: '.heic,.heif,image/heic,image/heif',
    formats: 'HEIC or HEIF. Exports the primary image as an sRGB JPEG',
    action: 'Convert to JPEG',
  },
  48: { accept: 'image/jpeg', formats: 'JPEG', action: 'Convert to PNG', multi: true },
  49: { accept: 'image/png', formats: 'PNG', action: 'Convert to WebP' },
  50: {
    accept: 'image/webp',
    formats: 'WebP. Animated files export their first displayed frame',
    action: 'Convert to PNG',
  },
  51: { accept: 'image/png', formats: 'PNG, up to 1 megapixel', action: 'Trace SVG paths' },
  52: { accept: 'image/jpeg', formats: 'Two or more JPEGs', action: 'Merge images', multi: true },
  55: { ...audio, action: 'Find silent intervals' },
  59: { ...raster, action: 'Generate icons' },
};
