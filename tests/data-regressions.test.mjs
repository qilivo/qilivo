import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { X509Certificate } from 'node:crypto';
import { registerHooks } from 'node:module';
import Papa from 'papaparse';
import { formulaRisk, plainAmount } from '../src/lib/csv-safety.mjs';
import { csvOperation } from '../src/lib/remaining-data-csv.mjs';
import { privacyOperation } from '../src/lib/remaining-data-privacy.mjs';
import { jsonTable, parseTable, tableCsv, typedTable } from '../src/lib/tables.mjs';
import { convertCase } from '../src/lib/text-operations.mjs';

test('spreadsheet exports keep complete signed amounts and guard hidden formula prefixes', () => {
  const amounts = [
    '-42.10', '+1,250.00', '-5 %', '-€12,30', '-$42.10', '-1 234,56', '-.5', '+,75',
    '-10e-3', '-1.500,40', '-1\u00a0234,56', '+12\u202f340,33', "-1'500.45", '-', '+',
  ];
  const unsafe = [
    '=2+2', '@SUM(1)', '-A2', '+A1', '-$A$1', '-4+2', '-1e3+2', '--5', '-5\n=A1',
    ' \t42', '\r123', '\n=2', '\uFEFF =1', '\u200B+1+2', '\u00a0@SUM(A1)', ' ＝1+1',
  ];
  for (const value of amounts) {
    assert.equal(plainAmount(value), true, value);
    assert.equal(formulaRisk.test(value), false, value);
  }
  for (const value of unsafe) {
    assert.equal(plainAmount(value), false, value);
    assert.equal(formulaRisk.test(value), true, value);
  }
  const csv = Papa.unparse([[...amounts, ...unsafe]], { escapeFormulae: formulaRisk });
  assert.deepEqual(Papa.parse(csv, {delimiter:','}).data[0], [...amounts, ...unsafe.map(v => "'" + v)]);
});

test('the checker covers headers and report entries exactly once, without flagging negative amounts', async () => {
  const source = [['=Amount', 'Price'], ['-1,23', '-3.2E-4'], ['-2+3', '\uFEFF=7']];
  const input = Papa.unparse(source, {delimiter:';'});
  const check = await csvOperation(180, {input, delimiter:';'});
  assert.match(check.summary, /^3 formula-like/);
  const [safe, report] = check.files.map(f => Papa.parse(f.text, {delimiter:','}).data);
  assert.deepEqual(safe, [["'=Amount", 'Price'], source[1], ["'-2+3", "'\uFEFF=7"]]);
  assert.deepEqual(report.slice(1), [['1','1',"'=Amount"], ['3','1',"'=Amount"], ['3','2','Price']]);
  const again = await csvOperation(180, {input:check.files[0].text});
  assert.match(again.summary, /^0 formula-like/);
  assert.equal(again.files[0].text, check.files[0].text);
});

test('cleaning and joining do not turn trimmed or newly imported cells into formulas', async () => {
  const clean = await csvOperation(109, {input:'name,amount\n  =1+1,-42.10\ntext,', missing:'@A1'});
  assert.deepEqual(Papa.parse(clean.files[0].text).data.slice(1), [["'=1+1",'-42.10'],['text',"'@A1"]]);
  const joined = await csvOperation(70, {input:'id,amount\n01,-1e-6', second:'id,total\n01,=1+1', mode:'join', columns:'id'});
  assert.equal(joined.files[0].text, "id,amount,total\r\n01,-1e-6,'=1+1");
});

test('typed signed IDs stay text while negative JSON numbers keep their spelling', () => {
  const table = jsonTable('[{"id":"-0007","price":-42.10,"flag":"\\u200b=1","exp":-1e-6}]');
  assert.equal(tableCsv(table.rows, ',', true), "'-0007,-42.10,'\u200b=1,-1e-6");
  assert.equal(tableCsv(table.rows, ',', false), '-0007,-42.10,\u200b=1,-1e-6');
});

test('decimal commas require consistent grouping and preserve text columns', () => {
  const data = parseTable('id;value\n001;-1.234,56\n002;1\u202f000,50\n003;-,5\n004;+1,5e-3', ';', true);
  const want = [['001',-1234.56],['002',1000.5],['003',-0.5],['004',0.0015]];
  for (const excel of [false, true]) {
    assert.deepEqual(typedTable(data, ['text','number'], excel, ','), want);
    for (const value of ['1.234 567,89', '1 234.567,89', '1.2', '1.23.456', '1,2,3', '1,2E-999', '-1,00+1']) {
      assert.throws(() => typedTable({headers:['n'], rows:[[value]]}, ['number'], excel, ','), /Use Text/, value);
    }
  }
});

test('mail cleanup preserves folded retained headers and multipart content with CRLF line endings', () => {
  const head = 'Subject: Example\n continued\nContent-Type: multipart/mixed; boundary=q';
  const body = '--q\nContent-Transfer-Encoding: base64\n\nZm9v\n--q--\n';
  const source = 'Received: private\n private route\n' + head + '\n\n' + body;
  const clean = input => privacyOperation(167, {input, columns:'received'}).files[0].text;
  const expected = (head + '\n\n' + body).replaceAll('\n','\r\n');
  assert.equal(clean(source), expected);
  assert.equal(clean(expected), expected);
});

test('sentence case handles long punctuation runs and Unicode protected words', () => {
  const marks = '!'.repeat(20000);
  const input = 'HELLO' + marks + ' iPhone is here. «привіт»';
  assert.equal(convertCase({input, mode:'sentence', locale:'en', except:'iPhone'}), 'Hello' + marks + ' iPhone is here. «Привіт»');
});

// Resolve the two Vite import conventions for direct tests of the original
// TypeScript workers. No DOM, browser bundle or external request is needed.
async function runWorker(t, path) {
  const hooks = registerHooks({
    resolve(name, context, next) {
      if (name === './text-worker-utils') return next(name + '.ts', context);
      if (name === 'ajv/dist/refs/json-schema-draft-07.json')
        return {...next(name, context), importAttributes:{type:'json'}};
      return next(name, context);
    },
  });
  const previous = globalThis.self;
  let response;
  globalThis.self = {postMessage: result => { response = result; }};
  t.after(() => {
    hooks.deregister();
    if (previous === undefined) delete globalThis.self;
    else globalThis.self = previous;
  });
  await import(path);
  return async values => {
    response = undefined;
    await globalThis.self.onmessage({data:{values}});
    assert.ok(response);
    return response;
  };
}

test('certificate worker computes the same SHA-256 fingerprint for PEM and DER', async t => {
  const run = await runWorker(t, '../src/lib/text-cert.worker.ts');
  const input = readFileSync(new URL('../src/lib/text-example-cert.pem', import.meta.url), 'utf8');
  const native = new X509Certificate(input);
  const pem = (await run({input})).result.text;
  assert.match(pem, /Public key: Elliptic curve, P-256/);
  assert.match(pem, /Signature algorithm: ECDSA with SHA-256/);
  assert.ok(pem.includes('SHA-256 fingerprint: ' + native.fingerprint256));
  assert.equal((await run({input:'',file:Uint8Array.from(native.raw).buffer})).result.text, pem);
  assert.match((await run({input:input + input})).error, /one public PEM/);
  assert.match((await run({input:'-----BEGIN CERTIFICATE-----\n' + ' '.repeat(100000) + '?'})).error, /one public PEM/);
  const {X509CertificateGenerator, SubjectAlternativeNameExtension, BasicConstraintsExtension} = await import('@peculiar/x509');
  const keys = await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'}, false, ['sign','verify']);
  const cert = await X509CertificateGenerator.createSelfSigned({
    serialNumber:'01', name:'CN=Test certificate', keys, signingAlgorithm:{name:'ECDSA',hash:'SHA-256'},
    extensions:[
      new SubjectAlternativeNameExtension([{type:'dns',value:'test.example'},{type:'ip',value:'192.0.2.10'}]),
      new BasicConstraintsExtension(true, 1, true),
    ],
  }, crypto);
  const metadata = (await run({input:cert.toString('pem')})).result.text;
  assert.match(metadata, /Subject alternative names: DNS test\.example, IP 192\.0\.2\.10/);
  assert.match(metadata, /Certificate authority: Yes/);
});

test('draft-07 worker returns multiple paths, limits output and disallows external references', async t => {
  const run = await runWorker(t, '../src/lib/text-schema.worker.ts');
  const validate = (input, schema) => run({input:JSON.stringify(input), schema:JSON.stringify(schema)});
  const result = await validate({x:1,y:2}, {properties:{x:{type:'string'},y:{type:'boolean'}}});
  assert.match(result.result.text, /#\/x /);
  assert.match(result.result.text, /#\/y /);
  const many = (await validate(Array(250).fill(1), {items:{type:'string'}})).result.text;
  assert.equal(many.split('\n').length, 202);
  assert.match(many, /… and \d+ more\.$/);
  const large = (await validate(Array(50_000).fill(1), {items:{type:'string'}})).result.text;
  assert.match(large, /^Invalid instance\.[\s\S]*#\/0 [\s\S]*…$/);
  assert.match((await validate({}, {$schema:'https://json-schemaXorg/draft-07/schema#'})).error, /draft-07/);
  assert.match((await validate({}, {items:{$ref:'https://schema.example'}})).error, /External/);
  assert.match((await validate(1, {definitions:{num:{type:'number'}}, $ref:'#/definitions/num'})).result.text, /^Valid/);
});
