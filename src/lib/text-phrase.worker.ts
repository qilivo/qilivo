import { serve } from './text-worker-utils';
import { randomIndex, integer } from './text-operations.mjs';
import raw from './text-eff-words.txt?raw';
const words = raw.trim().split(/\r?\n/).map(line => line.split('\t')[1]);
serve((_, values) => {
  const count = integer(values.length, 'Number of words', 4, 16);
  const separator = values.separator === 'space' ? ' ' : values.separator === 'hyphen' ? '-' : '.';
  return Array.from({length:count}, () => words[randomIndex(words.length)]).join(separator);
});
