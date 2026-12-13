import { serve } from './text-worker-utils';
import { password, countText, uniqueLines, candidates, decodeJwt, uuidList, epoch, convertCase, dateDuration, fileSize } from './text-operations.mjs';
serve((rank, values) => {
  switch (rank) {
    case 7: return password(values);
    case 8: return countText(values.input);
    case 33: return {candidates:candidates(values.input)};
    case 38: return uniqueLines(values.input, values.trim, values.ignoreCase);
    case 40: return decodeJwt(values.input);
    case 41: return uuidList(values.count);
    case 44: return epoch(values);
    case 54: {
      const {input, mode, locale, except} = values;
      return convertCase({input, mode, locale, except});
    }
    case 56: {
      const {start, end, inclusive, business, holidays} = values;
      return dateDuration({start, end, inclusive, business, holidays});
    }
    case 57: {
      const {input, from, to, count} = values;
      return fileSize({input, from, to, count});
    }
    default: throw new Error('This tool is unavailable.');
  }
});
