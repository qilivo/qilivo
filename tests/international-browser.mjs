// Exercise localized UI and verify that private input survives intact.
import assert from 'node:assert/strict';
import {access, mkdir, readFile, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {chromium, firefox, webkit} from 'playwright';
import {createPreviewServer} from '../scripts/local-preview.mjs';
import {locales,localizedPath} from '../src/data/locales.mjs';
const engine=process.env.QA_BROWSER||'chromium';
const server=createPreviewServer(resolve('dist'));
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const origin='http://127.0.0.1:'+server.address().port;
const passed=[],failures=[],blocked=new Set();
let browser;
try{
  let executablePath;
  if(engine==='chromium')for(const f of [process.env.CHROME_PATH,chromium.executablePath(),'C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].filter(Boolean)){
    try{await access(f);executablePath=f;break;}catch{}
  }
  browser=await ({chromium,firefox,webkit}[engine]).launch({executablePath});
  const context=await browser.newContext({acceptDownloads:true,viewport:{width:390,height:844}});
  await context.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(/^https?:$/.test(url.protocol) && (url.origin!==origin || !['GET','HEAD'].includes(route.request().method()) || url.toString().includes('qilivo_private_test'))) {
      blocked.add(url.origin);await route.abort();
    }else await route.continue();
  });
  const page=await context.newPage();
  page.setDefaultTimeout(5000);
  for(const locale of locales){
    const dict=locale.slug==='en'?{}:JSON.parse(await readFile('src/i18n/messages/'+locale.slug+'.json','utf8'));
    const t=s=>dict[s]??s;
    const href=p=>localizedPath(p,locale);
    const open=async p=>assert.equal((await page.goto(origin+href(p))).status(),200);
    const mark=s=>passed.push(locale.slug+' / '+s);
    try{
      await open('/');
      assert.equal(await page.locator('html').getAttribute('lang'),locale.tag);
      const search=page.locator('[data-search]');
      await search.fill(t('EXIF Remover'));
      assert.ok(await page.locator('.tool-card[href="'+href('/en/metadata/photo-remove/')+'"]').isVisible());
      await search.fill('qilivo_private_test_123');
      assert.equal(await page.locator('#filter-status').innerText(),t('No matching tools. Try another word or category.'));
      await search.press('Enter');assert.ok(await page.locator('[data-reset]').evaluate(el=>el===document.activeElement));
      mark('localized search and empty state');
      await open('/en/structured-data/diff/');
      // Force the worker path, using a private test value that is never part of a URL.
      const marker='qilivo_private_test'+'x'.repeat(34000);
      const json=JSON.stringify({confidential:marker,language:'Result ready.'});
      await page.locator('#json-original').fill(json);await page.locator('#json-updated').fill(json);
      await page.locator('[data-compare]').click();
      await page.waitForFunction(s=>document.querySelector('[data-status]')?.textContent===s,t('The JSON values match.'));
      assert.equal(await page.locator('#json-original').inputValue(),json);
      await page.locator('#json-updated').fill('{oops}');
      await page.locator('[data-compare]').click();
      await page.waitForFunction(()=>document.querySelector('[data-errors]')?.hidden===false);
      assert.ok((await page.locator('#json-updated-error').innerText()).includes(t('Put an object key in double quotes.')));
      mark('worker result, localized error and preserved private input');
      const counterWorker=page.waitForEvent('worker');
      await open('/en/text/count/');
      await counterWorker;
      const counter=page.locator('[data-text-rank="8"]');
      const sampleText='Hello 👩‍💻\n猫';
      await counter.locator('[data-key=input]').fill(sampleText);
      await counter.locator('[data-run]').click();
      const report=[
        t('Words: {0}').replace('{0}','2'),
        t('Characters: {0}').replace('{0}','9'),
        t('Lines: {0}').replace('{0}','2'),
      ].join('\n');
      await counter.locator('[data-text-result]:not([hidden])').waitFor();
      assert.equal(await counter.locator('[data-output]').textContent(),report);
      const [textDownload]=await Promise.all([page.waitForEvent('download'),counter.locator('[data-download]').click()]);
      assert.equal(textDownload.suggestedFilename(),'text-count.txt');
      const stream=await textDownload.createReadStream();
      const chunks=[];
      for await(const chunk of stream)chunks.push(chunk);
      assert.equal(Buffer.concat(chunks).toString('utf8'),report);
      assert.equal(await counter.locator('[data-key=input]').inputValue(),sampleText);
      mark('localized word-counter worker, graphemes and downloaded report');
      await open('/en/calculators/unit/');
      const decimal=new Intl.NumberFormat(locale.tag).formatToParts(1.5).find(p=>p.type==='decimal').value;
      await page.locator('#unit-from').selectOption('m');await page.locator('#unit-to').selectOption('cm');
      await page.locator('#unit-value').fill(locale.slug==='hi'?'१.५':'1'+decimal+'5');
      assert.equal(await page.locator('[data-conversion-result]').innerText(),'150 cm');
      assert.equal(await page.locator('#unit-from option[value="m"]').innerText(),t('Metres'));
      mark('number input, native digits and translated measurement choices');
      await open('/en/metadata/photo-remove/');
      await page.locator('[data-sample]').click();
      const save=page.locator('[data-save]');await save.waitFor();
      assert.equal(await page.locator('[data-heading]').innerText(),t('Verified JPEG copy'));
      const [download]=await Promise.all([page.waitForEvent('download'),save.click()]);assert.match(download.suggestedFilename(),/without-exif\.jpg$/);
      mark('localized JPEG result and real download');
      const bad=await page.goto(origin+href('/missing-page-for-language-test/'));
      assert.equal(bad.status(),404);assert.equal(await page.locator('html').getAttribute('lang'),locale.tag);
      mark('localized 404');
    }catch(e){failures.push({locale:locale.slug,error:String(e.stack||e).slice(0,1000)});}
  }
}finally{
  await browser?.close();server.closeAllConnections();await new Promise(ok=>server.close(ok));
  await mkdir('qa/site-review',{recursive:true});
  await writeFile('qa/site-review/international-'+engine+'.json',JSON.stringify({engine,passed,failures,unexpectedNetwork:[...blocked]},null,2)+'\n');
}
console.log(JSON.stringify({engine,passed:passed.length,failures,unexpectedNetwork:[...blocked]}));
assert.equal(failures.length,0);assert.equal(blocked.size,0);

