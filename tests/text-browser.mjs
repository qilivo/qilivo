import assert from 'node:assert/strict';
import { rootCertificates } from 'node:tls';
import { X509Certificate } from 'node:crypto';

export async function testTextTools({page, origin, check}) {
  const results = page.locator('[data-output]');
  const field = key => page.locator('#text-' + key);
  async function run() {
    await page.locator('[data-run]').click();
    await page.locator('[data-text-result]').waitFor({state:'visible', timeout:20_000});
    return results.innerText();
  }
  async function invalid(message) {
    await page.locator('[data-run]').click();
    await page.locator('[data-text-status]').filter({hasText:message}).waitFor({timeout:20_000});
    assert.equal(await page.locator('[data-text-result]').isVisible(), false);
  }
  async function test(path, action) {
    await check('Text tool ' + path, async () => {
      await page.goto(origin + '/en/' + path + '/', {waitUntil:'networkidle'});
      const bad = [];
      const watch = req => {
        const url = new URL(req.url());
        if (/^https?:$/.test(url.protocol) && (url.origin !== origin || req.method() !== 'GET' || url.search || req.postData()))
          bad.push(req.method() + ' ' + url.pathname);
      };
      page.on('request', watch);
      try { await action(); assert.deepEqual(bad, []); }
      finally { page.off('request', watch); }
    });
  }
  await test('passwords/generate', async () => {
    await field('length').fill('28');
    const first = await run();
    assert.equal(first.length, 28);
    for (const pattern of [/[A-Z]/,/[a-z]/,/\d/,/[^A-Za-z0-9]/]) assert.match(first,pattern);
    assert.notEqual(await run(), first);
    for (const key of ['upper','lower','digits','symbols']) await field(key).uncheck();
    await invalid('Select at least one character set');
  });
  await test('text/count', async () => {
    await field('input').fill('Hi 👩‍💻\nété');
    assert.equal(await run(), 'Words: 2\nCharacters: 8\nLines: 2');
    assert.equal(await page.locator('[data-download]').getAttribute('download'),'text-count.txt');
  });
  await test('developer/sql-format', async () => {
    await field('dialect').selectOption('postgresql');
    await field('input').fill('select id from stores where id = 7;');
    assert.match(await run(), /SELECT\s+id\s+FROM\s+stores\s+WHERE\s+id = 7;/);
  });
  await test('security/cert-view', async () => {
    const cert = new X509Certificate(rootCertificates[0]);
    await field('file').setInputFiles({name:'public.der',mimeType:'application/pkix-cert',buffer:cert.raw});
    const text = await run();
    assert.match(text, /Issuer: .+/);
    assert.ok(text.includes(cert.serialNumber.toLowerCase()) || text.includes(cert.serialNumber));
    assert.ok(text.includes(new Date(cert.validTo).toISOString()));
    await field('file').setInputFiles([]);
    await field('input').fill(rootCertificates[0]);
    assert.equal(await run(), text);
    await field('input').fill('not a public certificate');
    await invalid('Enter one public PEM certificate');
  });
  await test('passwords/passphrase', async () => {
    await field('separator').selectOption('period');
    const phrase = await run();
    assert.equal(phrase.split('.').length,6);
    assert.match(phrase,/^[a-z.-]+$/);
    assert.notEqual(await run(),phrase);
  });
  await test('passwords/strength', async () => {
    await field('input').fill('12345678');
    const evaluation = await run();
    assert.match(evaluation, /Score: 0 \/ 4/);
    assert.ok(!evaluation.includes('12345678'));
  });
  await test('anonymization/pii-detection', async () => {
    await field('input').fill('Email me at pat@example.org from 192.0.2.10.');
    await page.locator('[data-run]').click();
    const list = page.locator('[data-pii-list] input');
    await list.first().waitFor();
    assert.equal(await list.count(),2);
    await list.nth(1).uncheck();
    await page.locator('[data-apply]').click();
    assert.equal(await results.innerText(),'Email me at [REDACTED] from 192.0.2.10.');
    await field('input').fill('Марія@пошта.укр / +380 67 123 45 67.');
    assert.equal(await page.locator('[data-text-result]').isVisible(),false);
    await page.locator('[data-run]').click();
    await list.nth(1).waitFor();
    await page.locator('[data-apply]').click();
    assert.equal(await results.innerText(),'[REDACTED] / [REDACTED].');
  });
  await test('text/deduplicate', async () => {
    await field('input').fill('Alpha\nALPHA\nBeta\n');
    await field('ignoreCase').check();
    assert.equal(await run(), 'Alpha\nBeta\n');
  });
  await test('security/jwt-view', async () => {
    const token = ['{"alg":"none"}','{"sub":"démo"}'].map(value => Buffer.from(value).toString('base64url')).join('.') + '.';
    await field('input').fill(token);
    const text = await run();
    assert.match(text,/Signature not verified/); assert.match(text,/démo/);
    await field('input').fill('wrong.token');
    await invalid('three-part');
  });
  await test('developer/uuid', async () => {
    await field('count').fill('12');
    const rows = (await run()).split('\n');
    assert.equal(new Set(rows).size,12);
    for (const row of rows) assert.match(row,/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
  await test('structured-data/xml-format', async () => {
    await field('input').fill('<r><b>before <i/> after</b><c/></r>');
    assert.equal(await run(),'<r>\n  <b>before <i/> after</b>\n  <c/>\n</r>');
    await field('input').fill('<!DOCTYPE note><note/>');
    await invalid('DTD');
    await field('input').fill('<note>');
    await invalid('well formed');
  });
  await test('developer/epoch', async () => {
    await field('input').fill('-0.001');
    assert.equal(await run(),'1969-12-31T23:59:59.999Z');
    await field('mode').selectOption('to');
    await field('input').fill('1970-01-01T02:00:00+02:00');
    assert.equal(await run(),'0 seconds');
  });
  await test('structured-data/schema', async () => {
    await field('schema').fill(JSON.stringify({type:'object',properties:{id:{type:'integer'}},required:['id']}));
    await field('input').fill('{"id":"bad"}');
    assert.match(await run(), /#\/id/);
    await field('input').fill('{"id":7}');
    assert.match(await run(), /^Valid\./);
    await field('schema').fill('{"$ref":"https://example.test/schema"}');
    await invalid('External schema references');
  });
  await test('text/case', async () => {
    await field('locale').selectOption('tr');
    await field('input').fill('Qilivo istanbul');
    await field('except').fill('Qilivo');
    assert.equal(await run(),'Qilivo İSTANBUL');
  });
  await test('calculators/date', async () => {
    await field('start').fill('2024-02-29'); await field('end').fill('2024-03-04');
    await field('inclusive').check(); await field('business').check();
    await field('holidays').fill('2024-03-01\n2024-03-01');
    assert.equal(await run(),'2 days');
  });
  await test('calculators/storage', async () => {
    await field('input').fill('1.5'); await field('from').selectOption('MiB');
    await field('count').fill('2'); await field('to').selectOption('kB');
    assert.equal(await run(),'3145.728 kB');
  });
}
