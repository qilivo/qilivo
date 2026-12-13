import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {indexTool, searchTools} from '../src/lib/tool-search.ts';
import {tools} from '../src/data/tools.ts';

for (const locale of ['en','de','es','fr','hi','it','ja','ko','nl','pl','pt-br']) {
  test('Search by local or English title, ' + locale, () => {
    const messages = locale === 'en' ? {} :
      JSON.parse(readFileSync(new URL('../src/i18n/messages/' + locale + '.json', import.meta.url),'utf8'));
    const titles = tools.map(t => messages[t.name] || t.name);
    const index = tools.map((t,i) => indexTool(titles[i], t.name, messages[t.description] || t.description));
    for (const [i, tool] of tools.entries()) {
      for (const q of [titles[i], tool.name]) {
        assert.equal(searchTools(index,q)[0], i, q);
      }
    }
  });
}

test('Explicit conversion direction, popular phrases, scripts, and reset', () => {
  const index = tools.map(t => indexTool(t.name,t.name,t.description));
  const find = query => searchTools(index, query).map(i => tools[i].name);
  for (const [query, name] of [
    ['convert JPEG-to-PDF','JPG to PDF'], ['pdf TO jpg','PDF to JPG'],
    ['convert pdf to docx','PDF to Word'], ['docx to pdf','Word to PDF'],
    ['convert pdf to word','PDF to Word'], ['word to pdf','Word to PDF'],
  ]) assert.deepEqual(find(query), [name]);
  for (const [query,name] of [
    ['photo compressor','Compress Image'],['merge pdf files','Merge PDF'],
    ['pdf compressor','Compress PDF'],['join pdf','Merge PDF'],['create qr code','QR Code Generator'],
    ['文字数 カウント','Word Counter'],['worter zahlen','Word Counter'],
    ['क्यूआर कोड बनाएं','QR Code Generator'],['pdf 합치기','Merge PDF'],
    ['remove metadata from photo','EXIF Remover'],['exif data viewer','EXIF Viewer'],
    ['remove location from photos','Remove GPS Data from Photos'],
    ['फोटो से लोकेशन कैसे हटाएं','Remove GPS Data from Photos'],
    ['compare json objects','JSON Diff'],['json 정렬','JSON Formatter'],
    ['convertir heic en jpg','HEIC to JPG'],['comparar dois pdfs','Compare PDF Files'],
  ]) assert.equal(find(query)[0], name);
  assert.deepEqual(find('zzzzzqilivo'), []);
  assert.deepEqual(find(''), tools.map(t => t.name));
});
