// Start pnpm dev, then set QA_DEV_URL if it runs on another port.
import assert from 'node:assert/strict';
import {access,mkdir,writeFile} from 'node:fs/promises';
import {chromium} from 'playwright';

const origin = new URL(process.env.QA_DEV_URL || 'http://127.0.0.1:4321').origin;
const candidates = [process.env.CHROME_PATH,chromium.executablePath(),'C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'];
let executablePath;
for(const path of candidates.filter(Boolean)){try{await access(path);executablePath=path;break;}catch{}}
const browser=await chromium.launch({executablePath,args:['--disable-gpu']});
const passed=[],errors=[],sensitiveRequests=[];
try {
  const page=await browser.newPage();
  // The form can recover on the main thread. Check worker failures even if the
  // comparison shown to the visitor looks correct.
  await page.addInitScript(() => {
    window.workerFailures = [];
    window.workerReplies = 0;
    window.Worker = class extends Worker {
      constructor(...args) {
        super(...args);
        this.addEventListener('error', e => window.workerFailures.push(e.message));
        this.addEventListener('message', () => window.workerReplies++);
      }
    };
  });
  const marker='qilivo-dev-private-test';
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',req=>{
    if(req.url().includes(marker) || req.postData()?.includes(marker)) sensitiveRequests.push(req.method());
  });
  const response=await page.goto(origin+'/fr/structured-data/diff/');
  assert.equal(response.status(),200);
  assert.equal(await page.locator('html').getAttribute('lang'),'fr');
  assert.equal(await page.url(),origin+'/fr/structured-data/diff/');
  await page.locator('#json-original').fill(JSON.stringify({[marker]:1}));
  await page.locator('#json-updated').fill(JSON.stringify({[marker]:2}));
  await page.locator('[data-compare]').click();
  await page.locator('[data-changes] li').first().waitFor({timeout:15000});
  assert.ok((await page.locator('[data-changes]').innerText()).includes(marker));
  assert.notEqual(await page.locator('[data-changes] strong').first().innerText(),'Changed');
  passed.push('French dev route processes private input in place and localizes the result');
  const padding = 'x'.repeat(17000);
  await page.locator('#json-original').fill(JSON.stringify({padding,[marker]:3}));
  await page.locator('#json-updated').fill(JSON.stringify({padding,[marker]:4}));
  await page.locator('[data-compare]').click();
  await page.locator('[data-changes] li').first().waitFor({timeout:15000});
  assert.deepEqual(await page.evaluate(()=>window.workerFailures),[]);
  assert.equal(await page.evaluate(()=>window.workerReplies),1);
  assert.ok((await page.locator('[data-changes]').innerText()).includes(marker));
  passed.push('Localized JSON over 32,000 characters completes in the worker without falling back');
  await page.locator('[data-language-picker] summary').click();
  await page.locator('[data-language-picker] a[lang=ja]').click();
  await page.waitForURL(origin+'/ja/structured-data/diff/');
  assert.equal(await page.locator('html').getAttribute('lang'),'ja');
  passed.push('Language switch preserves tool identity');
  await page.locator('footer a[href="/ja/support/"]').click();
  await page.waitForURL(origin+'/ja/support/');
  assert.equal(await page.locator('html').getAttribute('lang'),'ja');
  assert.equal(await page.locator('[data-language-picker] a[lang=fr]').getAttribute('href'),'/fr/support/');
  assert.equal(await page.locator('h1').count(),1);
  passed.push('Local support links and language switcher preserve the support page');
  const staticPage=await browser.newPage({javaScriptEnabled:false});
  try {
    const support=await staticPage.goto(origin+'/fr/support/');
    assert.equal(support.status(),200);
    assert.equal(await staticPage.locator('html').getAttribute('lang'),'fr');
    assert.ok(await staticPage.locator('main a[href="/fr/about/#source"]').first().isVisible());
    await staticPage.locator('[data-language-picker] summary').click();
    await staticPage.locator('[data-language-picker] a[lang="pt-BR"]').click();
    await staticPage.waitForURL(origin+'/pt-br/support/');
    assert.equal(await staticPage.locator('html').getAttribute('lang'),'pt-BR');
    passed.push('Support page and its source link remain usable without JavaScript');
  } finally {
    await staticPage.close();
  }
  const missing=await page.goto(origin+'/ja/this-route-is-missing/');
  assert.equal(missing.status(),404);
  assert.equal(await page.locator('html').getAttribute('lang'),'ja');
  passed.push('Unknown locale URL receives localized 404');
  const en=await page.goto(origin+'/en/pdf/merge/');
  assert.equal(en.status(),200);
  assert.equal(await page.locator('[data-language-picker] a').count(),11);
  assert.ok((await page.content()).includes('/@vite/client'));
  passed.push('English pages retain Vite live reload and list all languages');
  for (const [path,type] of [['/i18n/de.js','text/javascript'],['/fonts/lang/ja/font.css','text/css'],['/share-cards/hi/pdf/merge.png','image/png'],['/share-cards/ja/support.png','image/png'],['/sitemap.xml','application/xml']]) {
    const r=await page.request.get(origin+path);
    assert.equal(r.status(),200,path);
    assert.ok(r.headers()['content-type']?.startsWith(type),path);
    if (path === '/sitemap.xml') assert.ok((await r.text()).includes('/ja/support/</loc>'));
  }
  passed.push('Dev serves locale messages, script fonts, translated social images and sitemap');
  assert.deepEqual(errors,[]);
  assert.deepEqual(sensitiveRequests,[]);
} finally {
  await browser.close();
  await mkdir('qa/site-review',{recursive:true});
  await writeFile('qa/site-review/dev-languages.json',JSON.stringify({origin,passed,errors,sensitiveRequests},null,2)+'\n');
}
console.log(JSON.stringify({passed:passed.length,errors:errors.length,privateInputsInRequests:sensitiveRequests.length}));
