import {parse as parseJson, stringify as printJson, isLosslessNumber, compareNumber} from 'lossless-json';
import {parseDocument as parseYaml, stringify as printYaml, visit, isScalar} from 'yaml';
import {diffLines} from 'diff';
import {lines,number} from './remaining-text-utils.mjs';
export function jsonValue(text){
  try {return parseJson(text);} catch(error) {throw new Error('Invalid JSON. '+error.message);}
}
function subtitleTime(value) {
  const m=/^(?:(\d{2,}):)?([0-5]\d):([0-5]\d)[,.](\d{3})$/.exec(value);
  if (!m) throw new Error('Invalid subtitle time: '+value);
  return ((Number(m[1]||0)*60+Number(m[2]))*60+Number(m[3]))*1000+Number(m[4]);
}
function stamp(ms,vtt) {
  const pad=(n,l=2)=>String(n).padStart(l,'0');
  return pad(Math.floor(ms/3600000))+':'+pad(Math.floor(ms/60000)%60)+':'+pad(Math.floor(ms/1000)%60)+(vtt?'.':',')+pad(ms%1000,3);
}
export function subtitleCues(input) {
  const normalized=input.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').trim();
  const vtt=/^WEBVTT(?:[ \t].*)?(?:\n|$)/.test(normalized);
  const blocks=normalized.split(/\n[ \t]*\n/);
  if (vtt) blocks.shift();
  const cues=[];
  for (const block of blocks) {
    if (vtt && /^NOTE(?:[\s]|$)/.test(block)) continue;
    const content=block.split('\n');
    const i=content[0].includes('-->')?0:1;
    const match=/^(\S+)\s+-->\s+(\S+)\s*$/.exec(content[i]||'');
    if (!match || !content.slice(i+1).join('').trim()) throw new Error('Check the time range and cue text in cue '+(cues.length+1)+'.');
    const start=subtitleTime(match[1]),end=subtitleTime(match[2]);
    if (end<=start) throw new Error('Cue '+(cues.length+1)+' must end after it starts.');
    if (cues.length && start<cues.at(-1).start) throw new Error('Cue starts must be in chronological order.');
    cues.push({start,end,text:content.slice(i+1).join('\n'),id:i?content[0]:''});
  }
  if (!cues.length) throw new Error('No subtitle cues found.');
  return {vtt,cues};
}
export function writeCues(cues,vtt,preserveIds=false) {
  return (vtt?'WEBVTT\n\n':'')+cues.map((c,i)=>(preserveIds&&c.id?c.id+'\n':vtt?'':(i+1)+'\n')+stamp(c.start,vtt)+' --> '+stamp(c.end,vtt)+'\n'+c.text).join('\n\n')+'\n';
}
function yamlCompatible(value,depth=0) {
  if (depth>100) throw new Error('Use at most 100 nested levels.');
  if (typeof value==='bigint') {if(value>BigInt(Number.MAX_SAFE_INTEGER)||value<BigInt(Number.MIN_SAFE_INTEGER)) throw new Error('Quote large integers as strings before converting YAML.');return Number(value);}
  if (typeof value==='number' && !Number.isFinite(value)) throw new Error('Infinity and NaN are not JSON values.');
  if (Array.isArray(value)) return value.map(v=>yamlCompatible(v,depth+1));
  if (value instanceof Map) {
    const obj=Object.create(null);
    for(const [k,v] of value){if(typeof k!=='string') throw new Error('Every mapping key must be text.');obj[k]=yamlCompatible(v,depth+1);}
    return obj;
  }
  return value;
}
function forYaml(v,depth=0) {
  if(depth>100) throw new Error('Use at most 100 nested levels.');
  if(isLosslessNumber(v)){const n=Number(v.value);if(!Number.isFinite(n)||compareNumber(v.value,String(n))!==0||Number.isInteger(n)&&!Number.isSafeInteger(n)) throw new Error('Quote high-precision numbers before converting to YAML.');return n;}
  if(Array.isArray(v))return v.map(e=>forYaml(e,depth+1));
  if(v && typeof v==='object') return Object.fromEntries(Object.entries(v).map(([k,x])=>[k,forYaml(x,depth+1)]));
  return v;
}
function color(value) {
  let v=value.trim().toLowerCase(),rgb,a=1;
  if(/^#[\da-f]{3,4}$|^#[\da-f]{6}$|^#[\da-f]{8}$/.test(v)){
    v=v.slice(1);if(v.length<=4)v=[...v].map(x=>x+x).join('');
    rgb=[0,2,4].map(i=>parseInt(v.slice(i,i+2),16)/255);if(v.length===8)a=parseInt(v.slice(6),16)/255;
  }else{
    const match=/^(rgb|rgba|hsl|hsla)\(([^)]+)\)$/.exec(v);if(!match)throw new Error('Enter a HEX, RGB, or HSL color.');
    const parts=match[2].split(',').map(x=>x.trim());
    if(parts.length!==(match[1].endsWith('a')?4:3)) throw new Error('Check the number of color components.');
    function numeric(s,max,allowPercent=true){const percent=s.endsWith('%');if(percent&&!allowPercent)throw new Error('Unexpected percent unit.');const n=number(percent?s.slice(0,-1):s,'color')/(percent?100:max);if(n<0||n>1)throw new Error('Color component outside its permitted range.');return n;}
    if(parts.length===4)a=numeric(parts[3],1);
    if(match[1].startsWith('rgb'))rgb=parts.slice(0,3).map(s=>numeric(s,255));
    else{
      const h=((number(parts[0].replace(/deg$/,''),'hue')%360)+360)%360/360;
      if(!parts[1].endsWith('%')||!parts[2].endsWith('%'))throw new Error('Use percentages for saturation and lightness.');
      const s=numeric(parts[1],1),l=numeric(parts[2],1);
      const hue=n=>{const k=(n+h*12)%12;return l-s*Math.min(l,1-l)*Math.max(-1,Math.min(k-3,9-k,1));};
      rgb=[hue(0),hue(8),hue(4)];
    }
  }
  return {rgb,a};
}
function asColor(v) {
  const {rgb,a}=color(v),bytes=rgb.map(x=>Math.round(x*255)),[r,g,b]=rgb;
  const max=Math.max(...rgb),min=Math.min(...rgb),range=max-min,l=(max+min)/2;
  const h=range?(max===r?(g-b)/range+(g<b?6:0):max===g?(b-r)/range+2:(r-g)/range+4)*60:0;
  const s=range/(1-Math.abs(2*l-1))||0;
  const fmt=x=>+x.toFixed(3),alpha=a<1?', '+fmt(a):'';
  const hex=[...bytes,...a<1?[Math.round(a*255)]:[]].map(n=>n.toString(16).padStart(2,'0')).join('').toUpperCase();
  return {text:'#'+hex+'\n'+(a<1?'rgba':'rgb')+'('+bytes.join(', ')+alpha+')\n'+(a<1?'hsla':'hsl')+'('+fmt(h)+', '+fmt(s*100)+'%, '+fmt(l*100)+'%'+alpha+')',swatch:'#'+hex};
}
function textDiff(a,b){
  const groups=diffLines(a,b,{timeout:1200});if(!groups)throw new Error('Too many differences. Try a smaller input.');
  const removed=new Set(),added=new Set();
  for(const g of groups)for(const l of lines(g.value.replace(/\n$/,'')))if(l.trim())(g.added?added:g.removed?removed:new Set()).add(l);
  const out=[];for(const g of groups){for(const l of lines(g.value.replace(/\n$/,''))){const prefix=g.added?(removed.has(l)?'Moved here':'Added'):g.removed?(added.has(l)?'Moved from':'Removed'):'Unchanged';out.push(prefix+' | '+l);if(out.length>10000)throw new Error('Use up to 10,000 output lines.');}}
  return {text:out.join('\n'),diff:true};
}
export function formats(rank,v) {
  switch(rank){
    case 71:{const {cues}=subtitleCues(v.input),vtt=v.mode==='WebVTT';return {text:writeCues(cues,vtt),filename:vtt?'subtitles.vtt':'subtitles.srt'};}
    case 74:return {text:printJson(jsonValue(v.input),null,v.space==='Compact'?0:v.space==='4 spaces'?4:2)};
    case 75:{const luminance=hex=>{const {rgb,a}=color(hex);if(a!==1)throw new Error('Choose opaque colors.');const d=rgb.map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);return d[0]*.2126+d[1]*.7152+d[2]*.0722;};const a=luminance(v.fg),b=luminance(v.bg),ratio=(Math.max(a,b)+.05)/(Math.min(a,b)+.05);
      const target={'AA normal text':4.5,'AA large text':3,'AAA normal text':7,'AAA large text':4.5,'Interface component':3}[v.mode];
      return {text:ratio.toFixed(2)+':1 · '+(ratio>=target?'Pass':'Fail')+'\n'+v.mode+' requires '+target+':1. The decision uses the unrounded ratio.'};}
    case 78:{const a=number(v.first,'the first value'),b=number(v.second,'the second value');let n,formula,percent=false;
      if(v.mode==='Percentage of a value'){n=a/100*b;formula=a+' ÷ 100 × '+b;}
      else if(v.mode==='Part as a percentage of whole'){n=a/b*100;formula=a+' ÷ '+b+' × 100';percent=true;}
      else if(v.mode==='Relative change'){n=(b-a)/a*100;formula='('+b+' − '+a+') ÷ '+a+' × 100';percent=true;}
      else{n=a/(b/100);formula=a+' ÷ ('+b+' ÷ 100)';}
      if(!Number.isFinite(n))throw new Error('This calculation is undefined or exceeds the numeric range.');
      return {text:formula+' = '+Number(n.toPrecision(13))+(percent?'%':'')};}
    case 79:return textDiff(v.input,v.second);
    case 83:{if(v.mode==='JSON to YAML')return {text:printYaml(forYaml(jsonValue(v.input))),filename:'converted.yaml'};
      const doc=parseYaml(v.input,{schema:'core',intAsBigInt:true,uniqueKeys:true});if(doc.errors.length||doc.warnings.length)throw new Error((doc.errors[0]||doc.warnings[0]).message);
      visit(doc,(_key,node)=>{if(isScalar(node)&&typeof node.value==='number'&&typeof node.source==='string'){
        const literal=node.source.trim();if(/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(literal)&&(!Number.isFinite(node.value)||compareNumber(literal,String(node.value))!==0))throw new Error('Quote high-precision values before converting to JSON.');
      }});
      const value=doc.toJS({mapAsMap:true,maxAliasCount:50});return {text:JSON.stringify(yamlCompatible(value),null,2),filename:'converted.json'};}
    case 86:return asColor(v.input);
    case 104:{const output=[];for(const [i,line]of lines(v.input).entries())if(line.trim()){try{output.push(printJson(jsonValue(line)));}catch(e){throw new Error('Line '+(i+1)+': '+e.message);}}if(!output.length)throw new Error('Enter at least one record.');return {text:'[\n'+output.join(',\n')+'\n]'};}
    case 115:{if(v.mode==='Encode'){const bytes=v.binary?new Uint8Array(v.binary):new TextEncoder().encode(v.input);let data='';for(let i=0;i<bytes.length;i+=16384)data+=String.fromCharCode(...bytes.subarray(i,i+16384));return {text:btoa(data),filename:'encoded.txt'};}
      const data=v.input.replace(/[\t\n\r ]/g,'');if(!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(data))throw new Error('Invalid Base64 alphabet, length, or padding.');
      const raw=atob(data);if(btoa(raw)!==data)throw new Error('Noncanonical Base64 padding bits.');const bytes=Uint8Array.from(raw,x=>x.charCodeAt(0));
      let text;try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{text='Binary result: '+bytes.length+' bytes.';}
      return {text,bytes,filename:'decoded.bin'};}
    case 116:try{return {text:v.mode==='Encode'?encodeURIComponent(v.input):decodeURIComponent(v.input)};}catch{throw new Error('Invalid percent escape or Unicode in this component.');}
  }
}
