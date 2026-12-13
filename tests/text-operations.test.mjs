import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {X509Certificate} from 'node:crypto';
import {password, countText, candidates, redact, uniqueLines, decodeJwt, uuidList, convertCase, epoch, dateDuration, fileSize} from '../src/lib/text-operations.mjs';

test('passwords enforce all chosen character sets and length', () => {
  for (let i=0;i<30;i++) {
    const p = password({length:'11',upper:true,lower:true,digits:true,symbols:true});
    assert.equal(p.length,11);
    for (const pattern of [/[A-Z]/,/[a-z]/,/\d/,/[^A-Za-z0-9]/]) assert.match(p,pattern);
  }
  assert.throws(() => password({length:'8'}));
  assert.throws(() => password({length:'2',lower:true}));
});
test('EFF list has 7,776 unique words and every five-dice outcome exactly once', () => {
  const lines = readFileSync(new URL('../src/lib/text-eff-words.txt',import.meta.url),'utf8').trim().split(/\r?\n/);
  const rows = lines.map(line => line.split('\t'));
  assert.ok(rows.every(([key,word]) => /^[1-6]{5}$/.test(key) && word));
  assert.equal(new Set(rows.map(r => r[0])).size,7776);
  assert.equal(new Set(rows.map(r => r[1])).size,7776);
});
test('sample PEM contains a readable public certificate', () => {
  const cert = new X509Certificate(readFileSync(new URL('../src/lib/text-example-cert.pem',import.meta.url)));
  assert.match(cert.subject,/Qilivo/);
  assert.equal(cert.keyUsage[0],'1.3.6.1.5.5.7.3.2');
});
test('counts graphemes including a family emoji and CRLF as a line break', () => {
  assert.equal(countText('a\r\n👨‍👩‍👧‍👦 e\u0301'),'Words: 2\nCharacters: 5\nLines: 2');
});
test('deduplicates with configured sensitivity and preserves end of file newline', () => {
  assert.equal(uniqueLines('A \r\na\n A\r\nB\r\n',true,true),'A \nB\n');
  assert.equal(uniqueLines('a\n\n\na',false,false),'a\n');
});
test('selective PII review only replaces the chosen spans', () => {
  const text = 'A test@example.org case at 192.0.2.4 or 555.999.2.1.';
  const hits = candidates(text);
  assert.deepEqual(hits.map(x=>x.type),['Email','IPv4 address']);
  assert.equal(redact(text,hits.slice(0,1)),'A [REDACTED] case at 192.0.2.4 or 555.999.2.1.');
});
test('PII review keeps complete international numbers and Unicode addresses in the selected spans', () => {
  const identifiers = ['+380 67 123 45 67', '+38 (067) 123-45-67', '+380671234567', '+1 (202) 555-0179', '+33 6 12 34 56 78', 'Марія@пошта.укр', 'cafe\u0301@example.org'];
  const input = identifiers.join(', ') + '.';
  const hits = candidates(input);
  assert.deepEqual(hits.map(({start,end})=>input.slice(start,end)),identifiers);
  assert.equal(redact(input,hits),identifiers.map(()=>'[REDACTED]').join(', ')+'.');
  assert.deepEqual(candidates('x'.repeat(100_000)), []);
});
test('decodes unverified JWT objects and rejects invalid wrapping', () => {
  const token = ['{"alg":"none"}','{"value":"🌍"}'].map(v=>Buffer.from(v).toString('base64url')).join('.')+'.';
  assert.match(decodeJwt(token), /🌍/); assert.throws(()=>decodeJwt('a.?.x'));
});
test('generates canonical v4 IDs', () => {
  const ids=uuidList('150').split('\n');
  assert.equal(new Set(ids).size,150);
  for(const id of ids)assert.match(id,/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
});
test('timestamp conversions handle offset, negative subsecond, and invalid leap dates', () => {
  assert.equal(epoch({mode:'to',input:'1969-12-31T23:59:59.999Z',units:'seconds'}),'-0.001 seconds');
  assert.equal(epoch({mode:'to',input:'1970-01-01T02:00:00+02:00',units:'milliseconds'}),'0 milliseconds');
  assert.equal(epoch({mode:'from',input:'-0.001',units:'seconds'}),'1969-12-31T23:59:59.999Z');
  assert.throws(()=>epoch({mode:'to',input:'2025-02-29T12:00:00Z',units:'seconds'}));
});
test('case conversion handles Turkish and preserves exceptions',()=>{
  assert.equal(convertCase({input:'Qilivo istanbul',except:'Qilivo',locale:'tr',mode:'upper'}),'Qilivo İSTANBUL');
});
test('sentence case starts every sentence of lower-case and upper-case text',()=>{
  const sentence=(input,except='')=>convertCase({input,except,locale:'en',mode:'sentence'});
  assert.equal(sentence('hello world. second sentence here. third one? yes! ok'),'Hello world. Second sentence here. Third one? Yes! Ok');
  assert.equal(sentence('HELLO WORLD. SECOND SENTENCE HERE. THIRD ONE'),'Hello world. Second sentence here. Third one');
  assert.equal(sentence('first line\nsecond line. third'),'First line\nSecond line. Third');
  assert.equal(sentence('he left. "see you," she said. "bye"'),'He left. "See you," she said. "Bye"');
  assert.equal(sentence('привіт, світе. як справи? добре!'),'Привіт, світе. Як справи? Добре!');
});
test('sentence case keeps abbreviations, decimals, domains and protected words',()=>{
  const sentence=(input,except='')=>convertCase({input,except,locale:'en',mode:'sentence'});
  assert.equal(sentence('the meeting is at 5 p.m. tomorrow. bring the report.'),'The meeting is at 5 p.m. tomorrow. Bring the report.');
  assert.equal(sentence('use e.g. apples or pears. not plums.'),'Use e.g. apples or pears. Not plums.');
  assert.equal(sentence('version 3.5 is out. see example.com for details'),'Version 3.5 is out. See example.com for details');
  assert.equal(sentence('qilivo is here. iPhone too. next one','iPhone'),'Qilivo is here. iPhone too. Next one');
  assert.equal(convertCase({input:'the new iPhone is here. really',except:'iPhone',locale:'en',mode:'title'}),'The New iPhone Is Here. Really');
});
test('business day arithmetic handles duplicates, leap days and reversed bounds',()=>{
  assert.equal(dateDuration({start:'2024-02-29',end:'2024-03-04',inclusive:true,business:true,holidays:'2024-03-01\n2024-03-01'}),'2 days');
  assert.throws(()=>dateDuration({start:'2025-09-02',end:'2025-09-01'}));
});
test('file totals use exact decimal and binary arithmetic',()=>{
  assert.equal(fileSize({input:'1.5',from:'MiB',to:'kB',count:'2'}),'3145.728 kB');
  assert.equal(fileSize({input:'9007199254740993',from:'B',to:'B',count:'3'}),'27021597764222979 B');
  assert.throws(()=>fileSize({input:'-1',from:'B',to:'B',count:'3'}));
});
