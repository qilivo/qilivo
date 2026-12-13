import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {unzipSync,strFromU8} from 'fflate';
import {remainingText} from '../src/data/remaining-text.ts';
export async function testRemainingText({page,origin,check}){
  const rows=new Map(remainingText.map(([id,url,name])=>[id,{url,name}]));
  const workspace=page.locator('[data-remaining-text]');
  const field=k=>workspace.locator('[data-key="'+k+'"]');
  const run=async()=>{
    await workspace.locator('[data-run]').click();
    await workspace.locator('[data-run]:enabled').waitFor({timeout:180000});
  };
  const result=async()=>{
    const box=workspace.locator('[data-result]');
    assert.ok(await box.isVisible(),await workspace.locator('[data-status]').innerText());
    return workspace.locator('[data-output]').textContent();
  };
  async function download(selector='[data-download]') {
    const [file]=await Promise.all([page.waitForEvent('download'),workspace.locator(selector).click()]);
    return readFile(await file.path());
  }
  const cases={
    71:async()=>{const s=await result();assert.match(s,/^WEBVTT/);assert.match(s,/00:00:00\.000 --> 00:00:02\.500/);assert.equal((await download()).toString(),s);},
    74:async()=>{assert.match(await result(),/\n  "order": 9007199254740993/);await field('input').fill('{"error":}');await run();assert.match(await workspace.locator('[data-status]').innerText(),/Invalid JSON/);},
    75:async()=>{assert.match(await result(),/18\.88:1 · Pass/);await field('fg').fill('#ffffff');await run();assert.match(await result(),/1.00:1 · Fail/);},
    78:async()=>{assert.match(await result(),/= 12$/);await field('mode').selectOption('Relative change');await field('first').fill('40');await field('second').fill('50');await run();assert.match(await result(),/= 25%/);},
    79:async()=>{const s=await result();assert.match(s,/Removed \| First/);assert.match(s,/Added \| New line/);},
    83:async()=>{assert.deepEqual(JSON.parse(await result()),{team:['Ada','Lin']});await field('input').fill('{"decimal":2.125}');await field('mode').selectOption('JSON to YAML');await run();assert.match(await result(),/decimal: 2.125/);},
    85:async()=>{assert.match(await result(),/^Disallowed/);await field('url').fill('https://example.org/private/public/a');await run();assert.match(await result(),/^Allowed/);},
    86:async()=>{const s=await result();assert.match(s,/rgb\(51, 102, 153\)/);assert.match(s,/hsl\(210, 50%, 40%\)/);},
    89:async()=>{assert.match(await result(),/Valid URL set · 1 entries/);const xml=await field('input').inputValue();await field('input').fill(xml.replace('</urlset>','<url><loc>https://example.org/</loc></url></urlset>'));await run();assert.match(await result(),/Duplicate/);},
    90:async()=>{assert.match(await result(),/Valid reciprocal alternates across 2 pages/);await field('input').fill('https://example.org/en en https://example.org/en\nhttps://example.org/en fr https://example.org/fr');await run();assert.match(await result(),/Missing supplied page/);},
    91:async()=>{const url=new URL(await result());assert.equal(url.searchParams.get('utm_source'),'newsletter');assert.equal(url.searchParams.get('view'),'full');},
    93:async()=>{assert.match(await result(),/Words: 10 · Sentences: 2/);},
    94:async()=>{assert.equal(await result(),'3 tokens · o200k_base');await field('vocab').selectOption('cl100k_base (GPT-4 family)');await run();assert.equal(await result(),'3 tokens · cl100k_base');},
    104:async()=>{assert.match(await result(),/"id":9007199254740993/);await field('input').fill('1\n{');await run();assert.match(await workspace.locator('[data-status]').innerText(),/Line 2/);},
    114:async()=>{assert.match(await result(),/3 images · 1 missing · 1 empty · 1 with text/);},
    115:async()=>{const b64=await result();assert.equal(Buffer.from(b64,'base64').toString(),'Hello 🌍');await field('mode').selectOption('Decode');await field('input').fill('/wAB');await run();await result();assert.deepEqual(await download(),Buffer.from([255,0,1]));},
    116:async()=>{assert.equal(await result(),'caf%C3%A9%20%26%20tea');},
    121:async()=>{
      assert.equal(await result(),'Contact [EMAIL_001] or copy [EMAIL_001].');
      await field('input').fill('Zoë@example.org / Марія@пошта.укр.');
      await run();
      assert.equal(await result(),'[EMAIL_001] / [EMAIL_002].');
    },
    123:async()=>{assert.match(await result(),/2026-01-01T07:00:00.000Z/);assert.match(await result(),/Europe\/Kyiv/);},
    126:async()=>{assert.equal(await result(),'https://example.org/?id=15');},
    127:async()=>{assert.equal(await result(),'Item 1\nitem 2\nItem 11');},
    128:async()=>{assert.match(await result(),/\[0, 3\) "Ada"/);assert.match(await result(),/\[10, 13\) "Lin"/);},
    131:async()=>{await result();assert.equal(await workspace.locator('[data-serp-title]').innerText(),'Field notes from the coast');await field('mode').selectOption('Mobile');await run();await result();assert.ok((await workspace.locator('[data-snippet]').getAttribute('class')).includes('mobile'));},
    132:async()=>{assert.deepEqual(JSON.parse(await result()),{people:[{name:'[masked]',age:32}]});},
    135:async()=>{assert.equal(await result(),'Café\u200B');assert.match(await workspace.locator('[data-status]').innerText(),/U\+200B/);},
    152:async()=>{const s=await result();assert.match(s,/\[IP_001\]/);assert.match(s,/\[SECRET_001\]/);assert.doesNotMatch(s,/demo-secret|example\.org/);},
    153:async()=>{const s=await result();assert.match(s.split('\n')[1],/kitten/);assert.match(s,/similarity/);const citation=workspace.locator('[data-citations] details').first();await citation.locator('summary').click();assert.equal(await citation.locator('mark').innerText(),s.split('\n')[1]);},
    154:async()=>{assert.equal(await result(),'Copy this text.');},
    158:async()=>{await result();const files=unzipSync(await download());const v=strFromU8(Object.values(files)[0]);assert.match(v,/\[NAME_001\].*\[EMAIL_001\]/);assert.doesNotMatch(v,/Ada|ada@example/);},
    160:async()=>{await result();const file=Object.values(unzipSync(await download()))[0],chunks=JSON.parse(strFromU8(file));assert.ok(chunks.length>1);assert.ok(chunks.every(s=>s.tokens<=24));assert.doesNotMatch(chunks.map(c=>c.text).join(''),/Friday/);},
    161:async()=>{const chunks=JSON.parse(await result()),source=await field('input').inputValue();assert.ok(chunks.length>1);for(const [i,c]of chunks.entries()){assert.equal(c.source,'notes');assert.equal(c.text,source.slice(c.start,c.end));assert.ok(c.tokens<=12);if(i)assert.ok(c.start<=chunks[i-1].end);}assert.equal(chunks.at(-1).end,source.length);},
    162:async()=>{const s=await result();assert.match(s,/tabs.*URLs/);assert.match(s,/host_permissions.*example\.org/);},
    172:async()=>{await result();const data=Object.values(unzipSync(await download()))[0];assert.equal(strFromU8(data),'The blue fox jumps over a blue log.');},
    173:async()=>{assert.equal(await result(),'Write to [NAME_001] at [EMAIL_001].');const map=JSON.parse((await download('[data-map]')).toString());assert.ok(map.some(m=>m.original==='Ada'&&m.alias==='[NAME_001]'));},
    181:async()=>{const s=await result();assert.match(s,/00:00:00,000 --> 00:00:02,500/);assert.match(s,/\[NAME_001\]: Contact \[EMAIL_001\]/);},
    183:async()=>{const s=await result();assert.equal((s.match(/\[Sentence \d+\]/g)||[]).length,2);const source=await field('input').inputValue();for(const citation of s.split('\n\n'))assert.ok(source.includes(citation.replace(/^\[Sentence \d+\] /,'')));},
    184:async()=>{
      assert.match(await result(),/bonjour/i);
      assert.match(await page.locator('h1').innerText(),/English to French/);
      assert.doesNotMatch(await page.title(),/offline/i);
      assert.match(await workspace.innerText(),/Reopening the page may require a connection/);
    },
  };
  for(const [id,{url,name}]of rows){
    await check(id+' '+name+' / processing and result',async()=>{
      await page.goto(origin+url);
      await workspace.locator('[data-example]').click();
      await workspace.locator('[data-run]:enabled').waitFor({timeout:180000});
      await cases[id]();
    });
  }
}
