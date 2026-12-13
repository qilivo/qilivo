import { catalog } from './catalog.ts';
import { taskIcon } from './task-icons.ts';

const firstTools = [
  {
    rank: 1, engine: 'exif', id: 'exif-viewer', category: 'metadata', slug: 'photo-view', group: 'Photos',
    name: 'EXIF Viewer', tone: 'lilac',
    description: 'Check a JPEG’s EXIF tags for camera details and GPS coordinates.',
    action: 'View photo metadata', intro: 'Check the EXIF details in your JPEG before sharing the photo.'
  },
  {
    rank: 2, engine: 'exif', id: 'exif-remover', category: 'metadata', slug: 'photo-remove', group: 'Photos',
    name: 'EXIF Remover', tone: 'peach',
    description: 'Save a copy of your JPEG with its EXIF metadata removed.',
    action: 'Remove EXIF', intro: 'Remove EXIF metadata from a copy of a JPEG and keep your original photo.'
  },
  {
    rank: 3, engine: 'json', id: 'json-diff', category: 'structured-data', slug: 'diff', group: 'Developer',
    name: 'JSON Diff', tone: 'sage',
    description: 'Compare two JSON documents and see exactly which values changed.',
    action: 'Compare JSON', intro: 'Paste two JSON documents to find added, removed, and changed values.'
  },
  {
    rank: 4, engine: 'unit', id: 'unit-converter', category: 'calculators', slug: 'unit', group: 'Calculators',
    name: 'Unit Converter', tone: 'blue',
    description: 'Convert length, mass, temperature, area, volume, or time.',
    action: 'Convert units', intro: 'Choose a measurement and convert between units as you type.'
  }
] as const;

const tones = {Photos:'lilac', Developer:'sage', Calculators:'blue', PDF:'peach', Privacy:'sage', Text:'blue', Design:'lilac', Spreadsheets:'sage', 'Audio & video':'peach'} as const;
const featuredTools = firstTools.map(tool => ({ ...tool, icon: taskIcon(tool.category, tool.slug) }));
export const tools = [...featuredTools, ...catalog.map(([rank, url, name, group, engine, description]) => {
  const [, , category, slug] = url.split('/');
  return { rank, engine, id: category + '-' + slug, category, slug, group, name, icon: taskIcon(category, slug), tone: tones[group], description, intro: description };
})];
export type Tool = typeof tools[number];
export const needsLocalHelper = (tool: Tool) => [147, 148, 151, 186].includes(tool.rank);
export const toolUrl = (tool: Tool) => `/en/${tool.category}/${tool.slug}/`;
