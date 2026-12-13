import robotsParser from 'robots-parser';
import {parse as parseHtml} from 'parse5';
import {CronExpressionParser} from 'cron-parser';
import {httpUrl,lines} from './remaining-text-utils.mjs';
const tracking=new Set(['fbclid','gclid','dclid','gbraid','wbraid','msclkid','mc_cid','mc_eid','igshid','twclid','yclid','_hsenc','_hsmi']);
function alternates(input){
  const pages=new Map(),errors=[];
  for(const [i,line] of lines(input).entries()){
    if(!line.trim())continue;
    const fields=line.trim().split(/\s+/);if(fields.length!==3)throw new Error('Line '+(i+1)+' needs a source URL, language, and alternate URL.');
    const [from,lang,to]=fields;const page=httpUrl(from).href,target=httpUrl(to).href;
    if(lang!=='x-default'){try{Intl.getCanonicalLocales(lang);}catch{errors.push('Invalid language tag '+lang+' on '+page);}}
    const langs=pages.get(page)??new Map(),k=lang.toLowerCase();
    if(langs.has(k))errors.push('Repeated '+k+' on '+page);
    langs.set(k,target);pages.set(page,langs);
  }
  if(!pages.size)throw new Error('Add at least one alternate set.');
  for(const [page,langs]of pages){
    const own=[...langs].filter(([lang,to])=>lang!=='x-default'&&to===page).map(([lang])=>lang);
    if(!own.length)errors.push('Missing self-reference on '+page);
    for(const to of langs.values()){if(to===page)continue;const peer=pages.get(to);
      if(!peer)errors.push('Missing supplied page: '+to);
      else if(own.length?!own.some(ownLang=>peer.get(ownLang)===page):![...peer.values()].includes(page))errors.push('Missing return link from '+to+' to '+page);
    }
  }
  return {text:errors.length?errors.join('\n'):'Valid reciprocal alternates across '+pages.size+' pages.'};
}
export function sitemap(xml){
  if(/<!DOCTYPE/i.test(xml))throw new Error('DTD declarations are unsupported.');
  const doc=new DOMParser().parseFromString(xml,'application/xml');
  if(doc.getElementsByTagNameNS('*','parsererror').length)throw new Error('Invalid XML. Check element names and nesting.');
  const root=doc.documentElement,ns='http://www.sitemaps.org/schemas/sitemap/0.9',isIndex=root.localName==='sitemapindex';
  if(root.namespaceURI!==ns||!isIndex&&root.localName!=='urlset')throw new Error('Use urlset or sitemapindex in the sitemap 0.9 namespace.');
  const expected=isIndex?'sitemap':'url',seen=new Set(),errors=[];let n=0,host;
  const note=m=>{if(errors.length<100)errors.push(m);};
  for(const entry of root.children){
    if(entry.namespaceURI!==ns)continue;
    if(entry.localName!==expected){note('Unexpected element: '+entry.localName);continue;}
    n++;const locs=Array.from(entry.children).filter(x=>x.namespaceURI===ns&&x.localName==='loc');
    if(locs.length!==1){note('Entry '+n+' needs exactly one loc.');continue;}
    const u=locs[0].textContent.trim();try{
      if(u.length>=2048)throw new Error('Location must contain fewer than 2,048 characters.');
      const url=httpUrl(u);if(url.hash)note('Fragment in '+u);
      if(!host)host=url.host;else if(host!==url.host)note('Different host in '+u);
      if(seen.has(url.href))note('Duplicate location: '+u);seen.add(url.href);
    }catch(e){note('Entry '+n+': '+e.message);}
  }
  if(!n)note('No entries to validate.');
  if(n>50000||new TextEncoder().encode(xml).length>52428800)note('Sitemap exceeds the protocol limit.');
  return {text:errors.length?errors.join('\n'):'Valid '+(isIndex?'sitemap index':'URL set')+' · '+n+' entries.'};
}
function altAudit(input){
  const root=parseHtml(input),out=[];let missing=0,empty=0,labeled=0;
  const stack=[root];
  while(stack.length){const node=stack.pop();if(node.tagName==='img'){
    const attrs=Object.fromEntries(node.attrs.map(a=>[a.name,a.value]));let status;
    if(!Object.hasOwn(attrs,'alt')){missing++;status='Missing alt';}
    else if(!attrs.alt.trim()){empty++;status='Empty alt (check decoration)';}
    else{labeled++;status='Alt: '+attrs.alt;}
    out.push((attrs.src||attrs.srcset||'(no image URL)')+' — '+status);
  }
  const kids=node.childNodes||[];for(let i=kids.length-1;i>=0;i--)stack.push(kids[i]);}
  return {text:out.length+' images · '+missing+' missing · '+empty+' empty · '+labeled+' with text\n'+out.join('\n')};
}
function readability(text,spanish){
  const locale=spanish?'es':'en';
  const words=Array.from(new Intl.Segmenter(locale,{granularity:'word'}).segment(text)).filter(s=>s.isWordLike&&/\p{L}/u.test(s.segment)).map(s=>s.segment.toLowerCase());
  if(!words.length)throw new Error('Enter a passage containing words.');
  const sentences=Math.max(1,Array.from(new Intl.Segmenter(locale,{granularity:'sentence'}).segment(text)).filter(s=>/\p{L}/u.test(s.segment)).length);
  const syllables=words.reduce((n,word)=>{
    const base=spanish?word:word.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/,'');
    return n+Math.max(1,(base.match(spanish?/[aeiouáéíóúü]+/g:/[aeiouy]+/g)||[]).length);
  },0);
  const score=spanish?206.84-60*syllables/words.length-1.02*words.length/sentences:206.835-1.015*words.length/sentences-84.6*syllables/words.length;
  return {text:(spanish?'Fernández-Huerta':'Flesch reading ease')+': '+score.toFixed(1)+'\nWords: '+words.length+' · Sentences: '+sentences+' · Estimated syllables: '+syllables+'\nHigher scores usually indicate easier reading.'};
}
function permissions(input) {
  let m;try{m=JSON.parse(input);}catch{throw new Error('Enter a valid manifest.json document.');}
  if(!m||![2,3].includes(m.manifest_version))throw new Error('Use a Manifest V2 or V3 extension manifest.');
  const desc={tabs:'See tab information, which can include URLs and titles.',activeTab:'Temporary access to the active tab after an explicit user action.',storage:'Store and read extension data.',cookies:'Access cookies on separately permitted sites.',history:'Read or change browsing history.',downloads:'Manage browser downloads.',clipboardRead:'Read clipboard contents.',clipboardWrite:'Write to the clipboard.',webRequest:'Observe network requests on permitted hosts.',webRequestBlocking:'Block or modify matching requests where supported.',scripting:'Inject scripts into permitted tabs.',management:'Inspect or manage other installed extensions.',nativeMessaging:'Communicate with installed native applications.',bookmarks:'Read or modify bookmarks.',geolocation:'Request location data.',identity:'Use the browser identity service.',debugger:'Attach to tabs to inspect or control debugging sessions.',declarativeNetRequest:'Apply declared network-request rules.'};
  const out=[];
  for(const key of ['permissions','host_permissions','optional_permissions','optional_host_permissions']){
    if(m[key]!==undefined&&!Array.isArray(m[key]))throw new Error(key+' must be an array.');
    for(const s of m[key]||[]){if(typeof s!=='string')throw new Error('Permission names and host patterns must be strings.');
      const host=s==='<all_urls>'||s.includes('://');
      out.push(key+' · '+s+' — '+(host?(s==='<all_urls>'||s.includes('://*/*')?'Broad access across sites.':'Access limited by this host pattern.'):desc[s]||'Check this permission in the browser’s extension documentation.'));}
  }
  if(m.content_scripts!==undefined&&!Array.isArray(m.content_scripts))throw new Error('content_scripts must be an array.');
  for(const item of m.content_scripts||[])for(const target of item.matches||[])out.push('content_scripts · '+target+' — Inject declared scripts on matching pages.');
  return {text:out.length?out.join('\n'):'No permissions, hosts, or content-script matches declared.'};
}
export function webTool(rank,v){
  switch(rank){
    case 85:{const u=httpUrl(v.url),robots=robotsParser(new URL('/robots.txt',u).href,v.input),allowed=robots.isAllowed(u.href,v.agent.trim());
      if(!v.agent.trim())throw new Error('Enter a crawler name.');
      return {text:(allowed===false?'Disallowed':'Allowed')+' for '+v.agent+' at '+u.pathname+(u.search||'')};}
    case 89:return sitemap(v.input);
    case 90:return alternates(v.input);
    case 91:return {text:lines(v.input).filter(u=>u.trim()).map(s=>{const u=httpUrl(s.trim());for(const k of ['source','medium','campaign','term','content'])if(v[k]?.trim())u.searchParams.set('utm_'+k,v[k].trim());return u.href;}).join('\n')};
    case 93:return readability(v.input,v.mode.startsWith('Spanish'));
    case 114:return altAudit(v.input);
    case 123:{if(v.input.trim().split(/\s+/).length!==5)throw new Error('Use five cron fields: minute, hour, day, month and weekday.');
      if(v.start&&!/T.*(?:Z|[+-]\d\d:\d\d)$/i.test(v.start))throw new Error('Include a time and UTC offset in the start instant.');
      const fmt=new Intl.DateTimeFormat('en-GB',{timeZone:v.zone,dateStyle:'medium',timeStyle:'long'});const cron=CronExpressionParser.parse(v.input,{tz:v.zone,currentDate:v.start||new Date()});
      return {text:Array.from({length:5},()=>{const d=cron.next().toDate();return d.toISOString()+' · '+fmt.format(d)+' ('+v.zone+')';}).join('\n')};}
    case 126:{const keep=new Set(v.keep.split(',').map(k=>k.trim().toLowerCase()));return {text:lines(v.input).filter(s=>s.trim()).map(s=>{const u=httpUrl(s.trim());for(const k of [...u.searchParams.keys()])if(!keep.has(k.toLowerCase())&&(/^utm_/i.test(k)||tracking.has(k.toLowerCase())))u.searchParams.delete(k);return u.href;}).join('\n')};}
    case 131:{const u=httpUrl(v.url);return {text:v.title+'\n'+u.href+'\n'+v.input,snippet:{title:v.title,url:u.href,description:v.input,mobile:v.mode==='Mobile'}};}
    case 162:return permissions(v.input);
  }
}
