import assert from 'node:assert/strict';
import {readdir, mkdir, writeFile, access} from 'node:fs/promises';
import {join, relative, resolve, sep} from 'node:path';
import {chromium} from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import {createPreviewServer} from '../scripts/local-preview.mjs';
import {navigateLocal} from './local-navigation.mjs';

const dist=resolve('dist'), out=resolve('qa/site-review');
const baseline=process.argv.includes('--baseline');
const label=baseline?'before':'after';
await mkdir(out,{recursive:true});
const urls=(await readdir(dist,{recursive:true,withFileTypes:true})).filter(e=>e.isFile()&&(e.name==='index.html'||e.name==='404.html')).map(e=>{
  const path=relative(dist,join(e.parentPath,e.name)).split(sep).join('/');
  return '/'+path.replace(/index\.html$/,'');
}).sort();
const server=createPreviewServer();
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const origin='http://127.0.0.1:'+server.address().port;
const chrome=[process.env.CHROME_PATH,chromium.executablePath(),'C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'];
let executablePath;
for(const path of chrome.filter(Boolean)){try{await access(path);executablePath=path;break;}catch{}}
const browser=await chromium.launch({executablePath,args:['--disable-gpu']});
const widths=[320,390,768,1440];
const results={build:label,pages:urls.length,widths,views:0,issues:[],accessibility:[],home:{},initialRequests:{}};
function measure(){
  const issues=[];
  const viewport=document.documentElement.clientWidth;
  if(document.documentElement.scrollWidth>viewport+1)issues.push('page overflows viewport');
  for(const el of document.querySelectorAll('header nav,main h1,main h2,main h3,main button,main label,main input,main select,main textarea,main summary,main .tool-card,main .feature-caption,footer nav')){
    if(!el.getClientRects().length || el.closest('[hidden],.sr-only'))continue;
    const rect=el.getBoundingClientRect();
    if(!rect.width || !rect.height)continue;
    const frame=el.parentElement?.closest('.tool-panel,.feature-caption,.tool-card,.hero-copy,.reading,.directory,.related,main .wrap');
    if(rect.left < -1 || rect.right>viewport+1)issues.push(el.tagName+' outside viewport '+el.textContent.trim().slice(0,40));
    if(frame && !el.closest('.table-scroll')){
      const box=frame.getBoundingClientRect();
      if(rect.right>box.right+2 || rect.left<box.left-2)issues.push(el.tagName+' outside '+frame.className+': '+el.textContent.trim().slice(0,40));
    }
  }
  const walker=document.createTreeWalker(document.querySelector('main'),NodeFilter.SHOW_TEXT);
  const range=new Range();
  for(let node;node=walker.nextNode();){
    if(!node.textContent.trim())continue;
    const parent=node.parentElement;
    if(!parent || parent.closest('script,style,select,textarea,option,pre,[hidden],.sr-only,svg,details:not([open]) > :not(summary)'))continue;
    const frame=parent.closest('button,.button,.cards > li,.tool-panel,.feature-caption,.hero-copy,.reading,.related,.hub-section');
    if(!frame)continue;
    range.selectNodeContents(node);const box=frame.getBoundingClientRect();
    for(const r of range.getClientRects()){
      if(r.width && r.height && (r.left<box.left-2 || r.right>box.right+2 || r.top<box.top-3 || r.bottom>box.bottom+3)){
        issues.push('Text outside '+frame.className+': '+node.textContent.trim().slice(0,45));break;
      }
    }
  }
  return [...new Set(issues)];
}
const queue=[...urls];
const context=await browser.newContext({reducedMotion:'reduce'});
async function captureReferences(){
  const mobile={width:390,height:844};
  const references=[
    ['/', 'home-mobile', mobile],
    ['/', 'home-desktop', {width:1440,height:900}],
  ];
  if(!baseline){
    references.push(
      ['/en/pdf/', 'pdf', mobile],
      ['/en/metadata/photo-remove/', 'metadata-photo-remove', mobile],
      ['/en/workflows/', 'workflows', mobile],
    );
  }
  // Capture each reference on a fresh, foreground surface before parallel layout checks.
  // Resizing a shared Windows headless surface can repeat stale compositor tiles.
  for(const [route,name,viewport] of references){
    const page=await browser.newPage({viewport,deviceScaleFactor:1,reducedMotion:'reduce'});
    try{
      await navigateLocal(page,origin+route,{waitUntil:'load'});
      await page.evaluate(async()=>{
        await document.fonts.ready;
        await Promise.all([...document.images].filter(image=>image.loading!=='lazy').map(image=>image.decode()));
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      });
      await page.screenshot({path:join(out,label+'-'+name+'.png'),scale:'css'});
    }finally{
      await page.close();
    }
  }
}
try{
  await captureReferences();
  await Promise.all(Array.from({length:3},async()=>{
    const page=await context.newPage();
    while(queue.length){
      const url=queue.shift();
      await page.setViewportSize({width:390,height:844});
      await navigateLocal(page,origin+url,{waitUntil:'load'});await page.evaluate(()=>document.fonts.ready);
      if(url==='/'){
        const input=page.locator('[data-search]');
        results.home.searchTopAt390=Math.round((await input.boundingBox()).y);
        await page.locator('[data-show-all]').click();
        await page.evaluate(()=>document.querySelectorAll('main details').forEach(d=>d.open=true));
      }
      for(const width of widths){
        await page.setViewportSize({width,height:900});
        const issues=await page.evaluate(measure);results.views++;
        for(const issue of issues)results.issues.push({url,width,issue});
      }
      await page.setViewportSize({width:320,height:900});
      const style=await page.addStyleTag({content:':root{font-size:200%!important} body *{letter-spacing:.12em!important;word-spacing:.16em!important;line-height:1.5!important}p{margin-bottom:2em!important}'});
      const issues=await page.evaluate(measure);results.views++;
      for(const issue of issues)results.issues.push({url,width:'320 enlarged + text spacing',issue});
      await style.evaluate(el=>el.remove());
      if(!baseline && url.split('/').filter(Boolean).length===2 && url.startsWith('/en/')){
        const scan=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22a','wcag22aa']).analyze();
        results.accessibility.push({url,violations:scan.violations.map(v=>({id:v.id,targets:v.nodes.map(n=>n.target)}))});
      }
    }
    await page.close();
  }));
  for(const route of ['/','/en/calculators/unit/','/en/ai/local-translation/']){
    const page=await context.newPage();
    await navigateLocal(page,origin+route);await page.evaluate(()=>document.fonts.ready);
    results.initialRequests[route]=await page.evaluate(()=>performance.getEntriesByType('resource').map(e=>({path:new URL(e.name).pathname,bytes:e.encodedBodySize})));
    await page.close();
  }
}finally{
  await browser.close();await new Promise(ok=>server.close(ok));
  results.accessibility.sort((a,b)=>a.url.localeCompare(b.url));
  results.issues.sort((a,b)=>a.url.localeCompare(b.url));
  await writeFile(join(out,label+'-layout.json'),JSON.stringify(results,null,2));
}
console.log(JSON.stringify({pages:urls.length,views:results.views,issues:results.issues.length,hubAxe:results.accessibility.length,home:results.home,example:results.issues.slice(0,6)}));
assert.equal(results.views,urls.length*5);
if(!baseline){assert.equal(results.issues.length,0);assert.ok(results.accessibility.every(r=>!r.violations.length));}
