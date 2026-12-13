import assert from 'node:assert/strict';
import test from 'node:test';
import {formats} from '../src/lib/remaining-text-formats.mjs';
import {masker,privacy} from '../src/lib/remaining-text-privacy.mjs';

test('log masking covers authorization schemes, quoted credentials and overlapping aliases',()=>{
  const m=masker({terms:'Ada',mask:'Email, IP and credential values'});
  const txt=m.mask('Authorization: Bearer supplied-value\nAuthorization: Basic ZGVtbw==\n{"token":"literal-secret"}\nAda <ada@example.org>, Ada.');
  assert.doesNotMatch(txt,/supplied-value|ZGVtbw|literal-secret|example.org|Ada/i);
  assert.match(txt,/\[SECRET_001\]/);
  assert.equal(m.map.filter(x=>x.kind==='SECRET').length,3);
  assert.equal(m.map.filter(x=>x.kind==='NAME').length,1);
});

test('log masking covers Unicode addresses, punctuation and overlapping literal terms',()=>{
  const m=masker({terms:'contact Ada\nnew token',mask:'Email, IP and credential values'});
  assert.equal(m.mask('Марія@пошта.укр, Zoë@example.org. From 192.0.2.1.'),'[EMAIL_001], [EMAIL_002]. From [IP_001].');
  assert.equal(m.mask('contact Ada@example.org and new token=sample-value'),'[NAME_001] and [NAME_002]');
  assert.equal(m.mask('192.0.2.4.5 and 999.0.0.0'),'192.0.2.4.5 and 999.0.0.0');
  assert.equal(m.mask('x'.repeat(100_000)),'x'.repeat(100_000));
});

test('deidentified transcripts omit original filenames and share aliases across documents',()=>{
  const {files}=privacy(158,{files:[{name:'Ada intake.txt',text:'Ada joined.'},{name:'Ada follow-up.md',text:'Ada returned.'}],terms:'Ada'});
  assert.deepEqual(files.map(f=>f.name),['transcript-001.txt','transcript-002.txt']);
  assert.deepEqual(files.map(f=>f.text),['[NAME_001] joined.','[NAME_001] returned.']);
});

test('JSON paths preserve large unmasked numbers and value types in masked fields',()=>{
  const r=privacy(132,{input:'{"n":9007199254740993,"secrets":[42,true,"x"]}',paths:'/secrets/*'});
  assert.match(r.text,/"n": 9007199254740993/);
  assert.deepEqual(JSON.parse(r.text).secrets,[0,false,'[masked]']);
});

test('YAML conversions distinguish ordinary numbers from values that lose precision',()=>{
  assert.match(formats(83,{input:'{"number":0.125}',mode:'JSON to YAML'}).text,/number: 0.125/);
  assert.throws(()=>formats(83,{input:'{"number":9007199254740993}',mode:'JSON to YAML'}),/precision/);
  assert.throws(()=>formats(83,{input:'number: 0.123456789012345678901',mode:'YAML to JSON'}),/precision/);
});
