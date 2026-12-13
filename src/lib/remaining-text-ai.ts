import {datasets,integer,packageFiles} from './remaining-text-utils.mjs';
import {masker} from './remaining-text-privacy.mjs';
async function vocabulary(name:string) {
  const module = name.startsWith('cl100k_base') ? await import('gpt-tokenizer/encoding/cl100k_base') : await import('gpt-tokenizer/encoding/o200k_base');
  return (s:string) => module.encode(s,{disallowedSpecial:new Set()}).length;
}
// Search on Unicode scalar boundaries so an overlapping slice always decodes to the source text.
function chunks(text:string,source:string,limit:number,overlap:number,count:(t:string)=>number){
  const offsets=[0];let offset=0;
  for(const c of text){offset+=c.length;offsets.push(offset);}
  const result=[];let start=0;
  const tokenCount=(lo:number,hi:number)=>count(text.slice(offsets[lo],offsets[hi]));
  while(start<offsets.length-1){
    let lo=start+1, hi=Math.min(offsets.length-1,start+limit*24+64),end=start;
    while(lo<=hi){const mid=Math.floor((lo+hi)/2);if(tokenCount(start,mid)<=limit){end=mid;lo=mid+1;}else hi=mid-1;}
    if(end===start)throw new Error('This token limit is too small to preserve a Unicode character.');
    const part=text.slice(offsets[start],offsets[end]);
    result.push({source,start:offsets[start],end:offsets[end],tokens:count(part),text:part});
    if(result.length>5000) throw new Error('Too many chunks. Increase the token limit or use a shorter text.');
    if(end>=offsets.length-1)break;
    let next=end;if(overlap){lo=start+1;hi=end;while(lo<=hi){const mid=Math.floor((lo+hi)/2);if(tokenCount(mid,end)<=overlap){next=mid;hi=mid-1;}else lo=mid+1;}}
    start=next;
  }
  return result;
}
const modelCache=new Map<string,Promise<any>>();
type Passage={sourceIndex:number;part:number;text:string;start:number;end:number};
type Source={name:string;text:string};
let indexed:{sources:Source[];passages:Passage[];vectors:number[][]}|undefined;
async function model(task:string,id:string) {
  if (!modelCache.has(id)) modelCache.set(id,(async()=>{
    const path=new URL('/remaining-text-models/runtime/transformers.mjs',self.location.href).href;
    const {pipeline,env}=await import(/* @vite-ignore */ path);
    env.allowRemoteModels=false;env.allowLocalModels=true;env.localModelPath='/remaining-text-models/';env.useBrowserCache=false;
    env.backends.onnx.wasm.numThreads=1;
    env.backends.onnx.wasm.wasmPaths=new URL('/remaining-text-models/runtime/',self.location.href).href;
    return pipeline(task,id,{dtype:'q8',device:'wasm'});
  })().catch(e=>{modelCache.delete(id);throw e;}));
  return modelCache.get(id);
}
export async function aiTask(rank:number,v:Record<string,any>) {
  if([94,160,161].includes(rank)){
    const count=await vocabulary(v.vocab);
    if(rank===94)return {text:count(v.input)+' tokens · '+v.vocab.split(' ')[0]};
    const limit=integer(v.limit,1,8192,'Token limit'),overlap=integer(v.overlap,0,limit-1,'Token overlap');
    if(rank===161)return {text:JSON.stringify(chunks(v.input,v.source,limit,overlap,count),null,2)};
    const m=masker(v),files=datasets(v).map((d:any,i:number)=>{
      const source='document-'+String(i+1).padStart(3,'0');
      return {name:source+'.json',text:JSON.stringify(chunks(m.mask(d.text),source,limit,overlap,count),null,2)};
    });
    return packageFiles(files,'document-package.zip',{note:m.count+' replacements. Source labels follow input order. Review the text before sharing.'});
  }
  if(rank===153){
    if(!v.query.trim()||v.query.length>500)throw new Error('Enter a search query of 1–500 characters.');
    const sources:Source[]=datasets(v);
    async function embed(s:string[]){
      const extractor=await model('feature-extraction','Xenova/all-MiniLM-L6-v2');
      return (await extractor(s,{pooling:'mean',normalize:true})).tolist() as number[][];
    }
    if(!indexed||sources.length!==indexed.sources.length||sources.some((d,i)=>d.name!==indexed!.sources[i].name||d.text!==indexed!.sources[i].text)){
      const passages:Passage[]=[];
      for(const [i,d] of sources.entries()){
        let cursor=0,part=0;
        for(const raw of d.text.split(/\n\s*\n/)){
          const offset=d.text.indexOf(raw,cursor);
          cursor=offset+raw.length;
          let start=offset+raw.length-raw.trimStart().length;
          const chars=Array.from(raw.trim());
          for(let pos=0;pos<chars.length;pos+=550){
            const text=chars.slice(pos,pos+550).join(''),end=start+text.length;
            passages.push({sourceIndex:i,part:++part,text,start,end});start=end;
            if(passages.length>120)throw new Error('Use up to 120 passages per search.');
          }
        }
      }
      if(!passages.length)throw new Error('Enter at least one passage.');
      const vectors:number[][]=[];
      for(let i=0;i<passages.length;i+=8)vectors.push(...await embed(passages.slice(i,i+8).map(p=>p.text)));
      indexed={sources,passages,vectors};
    }
    const [query]=await embed([v.query]),{passages,vectors}=indexed;
    const matches=passages.map((p,i)=>({...p,score:vectors[i].reduce((sum,x,k)=>sum+x*query[k],0)}))
      .sort((a,b)=>b.score-a.score).slice(0,5);
    return {text:matches.map(p=>'['+sources[p.sourceIndex].name+' · passage '+p.part+' · similarity '+p.score.toFixed(3)+']\n'+p.text).join('\n\n'),sources,matches};
  }
  if(rank===184){
    if(!v.input.trim()||v.input.length>1500)throw new Error('Enter up to 1,500 characters of English text.');
    const translator=await model('translation','Xenova/opus-mt-en-fr');const translated=[];
    for(const sentence of new Intl.Segmenter('en',{granularity:'sentence'}).segment(v.input)){
      if(sentence.segment.length>750)throw new Error('Split sentences longer than 750 characters before translating.');
      const rows=await translator(sentence.segment.trim(),{max_new_tokens:256,num_beams:2});
      translated.push(rows[0].translation_text);
    }
    return {text:translated.join(' ')};
  }
  throw new Error('Unknown AI operation.');
}
