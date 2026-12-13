import { format, type SqlLanguage } from 'sql-formatter';
import { serve } from './text-worker-utils';
serve((_, values) => {
  try { return format(values.input, {language:values.dialect as SqlLanguage, keywordCase:'upper', tabWidth:2}); }
  catch { throw new Error('Could not format this query. Check the SQL syntax and selected dialect.'); }
});
