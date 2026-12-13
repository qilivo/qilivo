import {isLosslessNumber,stringify as printJson} from 'lossless-json';
import {jsonValue,subtitleCues,writeCues} from './remaining-text-formats.mjs';
import {datasets,safeName,packageFiles,lines,integer} from './remaining-text-utils.mjs';
import {emailAddress} from './text-identifiers.mjs';
export const invisible=/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u00ad\u061c\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/gu;
export function masker(v) {
  const terms=[...new Set(lines(v.terms||'').map(s=>s.trim()).filter(Boolean))].sort((a,b)=>b.length-a.length);
  if(terms.length>300||terms.some(t=>t.length>300))throw new Error('Use up to 300 literal terms of up to 300 characters.');
  const termsPattern=terms.length?new RegExp(terms.map(t=>t.replace(/[.*+?^$()|[\]\\]/g,'\\$&')).join('|'),'giu'):null;
  const aliases=new Map(),counts=new Map();let total=0;
  function alias(kind,raw){const key=kind+'\0'+raw.toLowerCase();if(!aliases.has(key)){
    const num=(counts.get(kind)||0)+1;counts.set(kind,num);
    aliases.set(key,{kind,original:raw,alias:'['+kind+'_'+String(num).padStart(3,'0')+']'});}
    total++;return aliases.get(key).alias;
  }
  function mask(source){
    const found=[];
    function collect(re,kind,accept){for(const match of source.matchAll(re)){const raw=match[0];if(!accept||accept(raw))found.push({at:match.index,end:match.index+raw.length,kind});}}
    if(v.mask!=='Only my additional terms'){
      collect(emailAddress,'EMAIL');
      if(v.mask!=='Email only'){
        collect(/(?<!\d|\d\.)(?:\d{1,3}\.){3}\d{1,3}(?!\d|\.\d)/g,'IP',raw=>raw.split('.').every(n=>+n<256));
        collect(/(?<![\da-f:])(?:[\da-f]{0,4}:){2,7}[\da-f]{0,4}(?![\da-f:])/gi,'IP',raw=>{try{return raw.length>2&&new URL('http://['+raw+']/').hostname.length>2;}catch{return false;}});
      }
      if(v.mask?.includes('credential')){
        collect(/\b(?:Bearer\s+[a-z\d._~+/-]+=*|(?:api[_-]?key|token|password|secret|authorization)["']?\s*[:=]\s*(?:(?:Bearer|Basic)\s+[a-z\d._~+/-]+=*|"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'|[^\s,;]+))/gi,'SECRET');
      }
    }
    if(termsPattern)collect(termsPattern,'NAME');
    found.sort((a,b)=>a.at-b.at||b.end-a.end);let at=0,result='';
    // Mask the union of overlapping spans, including chained overlaps. A
    // literal term can cover just the beginning of an email or a secret.
    for(let i=0;i<found.length;){
      const first=found[i++];
      let end=first.end;
      while(i<found.length&&found[i].at<end)end=Math.max(end,found[i++].end);
      result+=source.slice(at,first.at)+alias(first.kind,source.slice(first.at,end));
      at=end;
    }
    return result+source.slice(at);
  }
  return {mask,get map(){return [...aliases.values()];},get count(){return total;}};
}
function maskPaths(text,paths) {
  let value=jsonValue(text);let touched=0;
  const ptrs=lines(paths).map(s=>s.trim()).filter(Boolean);
  const neutral=v=>{
    if(isLosslessNumber(v))return 0;
    if(Array.isArray(v))return v.map(neutral);
    if(v&&typeof v==='object')return Object.fromEntries(Object.entries(v).map(([k,x])=>[k,neutral(x)]));
    if(typeof v==='string')return '[masked]';if(typeof v==='number')return 0;if(typeof v==='boolean')return false;return null;
  };
  function walk(v,parts,i){
    if(i===parts.length){touched++;return neutral(v);}
    if(!v||typeof v!=='object'||isLosslessNumber(v))return v;
    const key=parts[i];for(const k of key==='*'?Object.keys(v):Object.hasOwn(v,key)?[key]:[])v[k]=walk(v[k],parts,i+1);
    return v;
  }
  if(!ptrs.length||ptrs.length>100)throw new Error('Enter 1–100 JSON Pointer paths.');
  for(const path of ptrs){if(!path.startsWith('/')||/~(?![01])/.test(path))throw new Error('Use a JSON Pointer starting with / and valid ~0 or ~1 escapes.');
    const parts=path.slice(1).split('/').map(s=>s.replace(/~1/g,'/').replace(/~0/g,'~'));if(parts.length>100)throw new Error('Path exceeds 100 levels.');value=walk(value,parts,0);}
  if(!touched)throw new Error('None of the supplied paths matched. Check the input and paths.');
  return {text:printJson(value,null,2),note:touched+' matching values were masked.'};
}
export function privacy(rank,v){
  switch(rank){
    case 121:case 152:case 173:{const m=masker({...v,mask:rank===121?'Email only':v.mask});const result=m.mask(v.input);return {text:result,note:m.count+' replacements. Review the result before sharing.',map:rank===173&&m.count?JSON.stringify(m.map,null,2):undefined};}
    case 132:return maskPaths(v.input,v.paths);
    case 135:{const all=[...v.input.matchAll(invisible)];return {text:v.input.normalize(v.mode),note:all.length+' invisible controls.'+(all.length?' '+all.slice(0,30).map(m=>'U+'+m[0].codePointAt(0).toString(16).toUpperCase().padStart(4,'0')+' at '+m.index).join(', '):'')};}
    case 154:return {text:v.input.replace(/\r\n?/g,'\n').replace(invisible,c=>v.mode==='Keep joiners'&&/[\u200c\u200d]/.test(c)?c:'').normalize('NFC')};
    case 158:{const m=masker(v),files=datasets(v).map((d,i)=>({name:'transcript-'+String(i+1).padStart(3,'0')+'.txt',text:m.mask(d.text)}));return packageFiles(files,'transcripts.zip',{note:m.count+' replacements. Document numbers follow input order. Alias numbering is shared across the batch.'});}
    case 172:{const docs=datasets(v),rules=lines(v.rules).filter(s=>s.length).map((s,i)=>{const split=s.indexOf('\t');if(split<1)throw new Error('Rule '+(i+1)+' needs nonempty find text followed by a tab.');return [s.slice(0,split),s.slice(split+1)];});
      if(!rules.length||rules.length>100)throw new Error('Use 1–100 replacement rules.');
      let count=0;
      const files=docs.map((d,i)=>{let text=d.text;for(const [find,replace]of rules){const matches=text.split(find).length-1;count+=matches;if(text.length+matches*(replace.length-find.length)>5_000_000)throw new Error('A replacement would exceed 5 million output characters.');text=text.replaceAll(find,()=>replace);}return {name:(i+1)+'-'+safeName(d.name),text};});
      return packageFiles(files,'replaced-texts.zip',{note:count+' replacements across '+files.length+' documents.'});}
    case 181:{const {vtt,cues}=subtitleCues(v.input),m=masker(v);
      return {text:writeCues(cues.map(c=>({...c,text:m.mask(c.text)})),vtt,true),filename:vtt?'redacted.vtt':'redacted.srt',note:m.count+' replacements; '+cues.length+' cue time ranges retained.'};}
  }
}
export function localText(rank,v){
  switch(rank){
    case 127:{const collator=new Intl.Collator(v.locale,{numeric:v.numeric==='Natural ordering',sensitivity:v.case==='Ignore case'?'accent':'variant'});const suffix=/[\r\n]$/.test(v.input),items=lines(v.input);if(suffix)items.pop();return {text:items.sort(collator.compare).join('\n')+(suffix?'\n':'')};}
    case 128:{const flags=v.flags||'';if(!/^[dgimsuvy]*$/.test(flags))throw new Error('Unsupported regular expression flag.');
      const rx=new RegExp(v.pattern,flags.includes('g')?flags:flags+'g');const found=[];
      for(const m of v.input.matchAll(rx)){if(found.length===1000){found.push('Showing the first 1,000 matches.');break;}found.push('['+m.index+', '+(m.index+m[0].length)+') '+JSON.stringify(m[0])+(m.length>1?' · Groups '+JSON.stringify(m.slice(1)):'') );}
      return {text:found.length?found.join('\n'):'No matches.'};}
    case 183:{const count=integer(v.count,1,15,'Sentence count');
      const sentences=Array.from(new Intl.Segmenter('en',{granularity:'sentence'}).segment(v.input)).map(s=>s.segment.trim()).filter(Boolean);
      if(!sentences.length)throw new Error('Enter text containing a sentence.');
      if(sentences.length>6000)throw new Error('Use up to 6,000 sentences.');
      const stop=new Set('a an and are as at be by for from in is it of on or that the this to was were with'.split(' '));
      const docs=sentences.map(s=>new Set((s.toLowerCase().match(/[\p{L}\p{N}]+/gu)||[]).filter(w=>!stop.has(w))));
      const counts=new Map();for(const doc of docs)for(const w of doc)counts.set(w,(counts.get(w)||0)+1);
      const ranks=docs.map((d,i)=>({i,score:[...d].reduce((n,w)=>n+Math.log1p(counts.get(w)),0)/Math.sqrt(Math.max(1,d.size))}));
      const chosen=ranks.sort((a,b)=>b.score-a.score||a.i-b.i).slice(0,count).sort((a,b)=>a.i-b.i);
      return {text:chosen.map(({i})=>'[Sentence '+(i+1)+'] '+sentences[i]).join('\n\n')};}
  }
}
