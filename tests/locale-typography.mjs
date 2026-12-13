// Check actual font selection in Chromium. Geometry is measured in CSS pixels.
import assert from 'node:assert/strict';
import { access, mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { navigateLocal } from './local-navigation.mjs';
import { createPreviewServer } from '../scripts/local-preview.mjs';
import { locales, localizedPath } from '../src/data/locales.mjs';
import { tools, toolUrl } from '../src/data/tools.ts';
import { hubs } from '../src/data/navigation.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)),'..');
const out = join(root,'qa/locale-typography');
await mkdir(out,{recursive:true});
const sample = process.argv.includes('--sample');
const dist = resolve(root,process.env.QA_DIST || 'dist');
const server = createPreviewServer(dist);
await new Promise(ok => server.listen(0,'127.0.0.1',ok));
const origin = 'http://127.0.0.1:'+server.address().port;
const pages = sample ? ['/','/en/pdf/','/en/pdf/compress/','/en/ai/local-translation/','/about/','/support/','/contact/','/404.html']
  : ['/','/about/','/support/','/contact/','/404.html',...hubs.map(h=>h.url),...tools.map(toolUrl)];
const widths = [320,390];
const report = {sample,pagesPerLanguage:pages.length,widths,views:0,fonts:{},completedRoutes:[],navigationRetries:[],issues:[]};
const check = (ok, route, issue) => { if (!ok) report.issues.push({route,issue}); };
const fontFamilies = {hi:'Noto Sans Devanagari', ja:'Noto Sans JP', ko:'Noto Sans KR'};
const scripts = {hi:/\p{Script=Devanagari}/u,ja:/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u,ko:/\p{Script=Hangul}/u};
const familyKey = s => s.toLowerCase().replace(/[^a-z]/g,'');
let browser;
async function getFonts(page,selector) {
  const session = await page.context().newCDPSession(page);
  try {
    await session.send('DOM.enable');
    await session.send('CSS.enable');
    const {root:doc} = await session.send('DOM.getDocument');
    const {nodeId} = await session.send('DOM.querySelector',{nodeId:doc.nodeId, selector});
    if (!nodeId) return [];
    const {fonts} = await session.send('CSS.getPlatformFontsForNode',{nodeId});
    return fonts.map(({familyName,isCustomFont,glyphCount})=>({familyName,isCustomFont,glyphCount}));
  } finally { await session.detach(); }
}
async function waitForLayout(page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
  });
}
async function navigate(page,path) {
  return navigateLocal(page,origin+path,{waitUntil:'load'},()=>report.navigationRetries.push(path));
}
function geometry() {
  const issues = new Set(), width = document.documentElement.clientWidth, slack = 2;
  if (document.documentElement.scrollWidth > width + 1) issues.add('horizontal page overflow');
  const selector = 'header nav a, header summary, main :is(h1,h2,h3,p,label,button,select,textarea,input,summary), footer nav a';
  for (const item of document.querySelectorAll(selector)) {
    if (item.closest('[hidden],.sr-only,pre,.table-scroll,.serp') || !item.getClientRects().length) continue;
    const box = item.getBoundingClientRect();
    if (!box.width || !box.height) continue;
    const label = item.tagName+' '+item.textContent.trim().slice(0,45);
    if (box.left < -slack || box.right > width+slack) issues.add(label+' outside viewport');
    const frame = item.parentElement?.closest('.hero-copy,.tool-card,.tool-panel,.feature-caption,.hub-section,main .wrap');
    if (frame) {
      const f=frame.getBoundingClientRect();
      if (box.left < f.left-slack || box.right > f.right+slack) issues.add(label+' outside section');
    }
    if (['SELECT','TEXTAREA','INPUT'].includes(item.tagName)) continue;
    const walker=document.createTreeWalker(item,NodeFilter.SHOW_TEXT), r=new Range();
    for(let text; text=walker.nextNode();) {
      const parent=text.parentElement;
      if (!text.textContent.trim() || parent.closest('svg,option,select,textarea,[hidden],.sr-only,details:not([open]) > :not(summary)')) continue;
      r.selectNodeContents(text);
      for(const line of r.getClientRects()) {
        if(!line.width || !line.height) continue;
        if(line.left < -slack || line.right > width+slack) issues.add(label+' text outside viewport');
        // Native elements scroll by design. Test actual ancestor clipping on visible UI copy.
        for(let ancestor=parent;ancestor&&ancestor!==document.body;ancestor=ancestor.parentElement){
          const style=getComputedStyle(ancestor), b=ancestor.getBoundingClientRect();
          if(['hidden','clip'].includes(style.overflowX) && (line.left < b.left-slack || line.right > b.right+slack)) issues.add(label+' text clipped on x');
          if(['hidden','clip'].includes(style.overflowY) && (line.top < b.top-slack || line.bottom > b.bottom+slack)) issues.add(label+' text clipped on y');
        }
      }
    }
  }
  const heading=document.querySelector('main h1'), following=heading?.nextElementSibling;
  if(following && following.getBoundingClientRect().top < heading.getBoundingClientRect().bottom-1) issues.add('H1 overlaps following text');
  return [...issues];
}
async function fontSample(lang) {
  const path = localizedPath('/',lang);
  // Fresh context for each language, so the reported font downloads include first view.
  const context = await browser.newContext({reducedMotion:'reduce',viewport:{width:390,height:844},deviceScaleFactor:1});
  try {
    const page = await context.newPage(), failed = [];
    page.on('requestfailed',r => {if(r.resourceType()==='font')failed.push(r.url());});
    page.on('response',r => {if(r.request().resourceType()==='font' && r.status()>=400)failed.push(r.url());});
    const response = await navigate(page,path);
    assert.equal(response?.status(),200,'Missing '+path);
    await waitForLayout(page);
    const note=await page.locator('.hero-note').innerText();
    const emphasized=await page.locator('.hero h1 em').count() === 1;
    const reading=await getFonts(page,'.hero-note'), heading=await getFonts(page,emphasized ? '.hero h1 em' : '.hero h1');
    const requests=await page.evaluate(()=>performance.getEntriesByType('resource').filter(e=>/\.woff2?(?:\?|$)/i.test(e.name)).map(e=>({url:e.name,bytes:e.encodedBodySize})));
    report.fonts[lang.tag]={reading,heading,emphasized,fontRequests:requests.map(r=>({path:new URL(r.url).pathname,bytes:r.bytes}))};
    const wanted=fontFamilies[lang.slug] || 'DM Sans';
    const used=(fonts,name)=>fonts.some(f=>f.isCustomFont && f.glyphCount>0 && familyKey(f.familyName).includes(familyKey(name)));
    check(used(reading,wanted),path,'Actual browser font does not include '+wanted);
    if(scripts[lang.slug]) {
      check(scripts[lang.slug].test(note),path,'Font probe has no visible target-script text');
      check(used(heading,wanted),path,'Heading does not use the target-script family');
    } else check(used(heading,emphasized ? 'Instrument Serif' : wanted),path,'Unexpected Latin heading font');
    check(!failed.length && requests.length>0 && requests.every(r=>new URL(r.url).origin===origin),path,'Font failed, missing font request or external font');
    for(const r of requests){
      const f=new URL(r.url).pathname;
      if(f.startsWith('/fonts/lang/')) check(f.startsWith('/fonts/lang/'+lang.slug+'/'),path,'Unneeded other-language font '+f);
      if(f.startsWith('/fonts/ui/')) check(f==='/fonts/ui/'+lang.slug+'-home.woff2' || f==='/fonts/ui/'+lang.slug+'-tools.woff2',path,'Unneeded other-language subset '+f);
    }
    if(fontFamilies[lang.slug]){
      check(requests.some(r=>new URL(r.url).pathname==='/fonts/ui/'+lang.slug+'-home.woff2'),path,'Missing localized home font subset');
      await page.screenshot({path:join(out,lang.slug+'-home-mobile.png'),scale:'css'});
    }
  } finally {await context.close();}
}

try {
  const candidates=[process.env.CHROME_PATH,chromium.executablePath(),'C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'];
  let executablePath;
  for(const candidate of candidates.filter(Boolean)){try{await access(candidate);executablePath=candidate;break;}catch{}}
  browser = await chromium.launch({executablePath,args:['--disable-gpu']});
  report.browser=browser.version();
  for(const lang of locales) await fontSample(lang);
  const queue=locales.flatMap(lang=>pages.map(source=>({lang,path:localizedPath(source,lang)})));
  const context=await browser.newContext({reducedMotion:'reduce'});
  try {
    const jobs=await Promise.allSettled(Array.from({length:4},async()=>{
      const page=await context.newPage();
      while(queue.length){
        const {lang,path}=queue.shift();
        await page.setViewportSize({width:320,height:844});
        const res=await navigate(page,path);
        const ok=path.endsWith('/404.html') ? [200,404].includes(res?.status()) : res?.status()===200;
        check(ok,path,'Unexpected HTTP status '+res?.status());
        await waitForLayout(page);
        check(await page.locator('html').getAttribute('lang')===lang.tag,path,'Unexpected rendered lang');
        for(const width of widths){
          if(width!==320) await page.setViewportSize({width,height:844});
          const found=await page.evaluate(geometry);
          for(const issue of found)report.issues.push({route:path,width,issue});
          report.views++;
        }
        report.completedRoutes.push(path);
        if(!sample && report.completedRoutes.length%500===0)console.log(report.completedRoutes.length+' routes checked');
      }
      await page.close();
    }));
    const rejected=jobs.filter(item=>item.status==='rejected');
    if(rejected.length)throw new AggregateError(rejected.map(item=>item.reason),'One or more rendering workers failed');
  }finally{await context.close();}
}finally{
  await browser?.close();
  await new Promise(ok=>server.close(ok));
  report.completedRoutes.sort();
  await writeFile(join(out,sample?'sample.json':'report.json'),JSON.stringify(report,null,2)+'\n');
}
console.log(JSON.stringify({views:report.views,languages:Object.keys(report.fonts).length,issues:report.issues.length,first:report.issues.slice(0,12)}));
assert.equal(report.views,locales.length*pages.length*widths.length);
assert.equal(new Set(report.completedRoutes).size,locales.length*pages.length);
assert.equal(report.issues.length,0,'See qa/locale-typography/');
