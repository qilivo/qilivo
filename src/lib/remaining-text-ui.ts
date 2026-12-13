import {remainingTextForms} from './remaining-text-forms';
import { clearToolResult, reportToolResult } from './support.mjs';
import { toolRun } from './tool-run.mjs';
export function initRemainingText(root:HTMLElement){
  const operation=toolRun();
  const rank=Number(root.dataset.remainingText),def=remainingTextForms[rank];
  const get=<T extends HTMLElement>(s:string)=>root.querySelector<T>(s)!;
  const form=get<HTMLFormElement>('form'),status=get('[data-status]'),panel=get('[data-result]'),output=get('[data-output]'),heading=get('[data-heading]');
  const run=get<HTMLButtonElement>('[data-run]'),cancel=get<HTMLButtonElement>('[data-cancel]'),save=get<HTMLAnchorElement>('[data-download]'),map=get<HTMLAnchorElement>('[data-map]');
  const sample=get<HTMLButtonElement>('[data-example]'),snippet=get('[data-snippet]'),swatch=get('[data-swatch]'),group=get('[data-file-preview]'),fileText=get('[data-file-text]'),pick=get<HTMLSelectElement>('[data-output-file]');
  const citations=root.querySelector<HTMLElement>('[data-citations]');
  const input=(key:string)=>form.querySelector<HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement>('[data-key="'+key+'"]')!;
  let worker:Worker|undefined,timer:number|undefined,running=false,version=0,urls:string[]=[],files:{name:string;text:string}[]=[];
  function finish(){running=false;run.disabled=false;cancel.hidden=true;clearTimeout(timer);}
  function reset(){
    clearToolResult(root);
    version++;if(running){worker?.terminate();worker=undefined;}finish();
    for(const url of urls)URL.revokeObjectURL(url); urls=[];
    files=[];panel.hidden=true;output.hidden=false;output.replaceChildren();fileText.replaceChildren();pick.replaceChildren();
    if(citations){citations.hidden=true;citations.replaceChildren();}
    save.hidden=true;map.hidden=true;save.removeAttribute('href');map.removeAttribute('href');group.hidden=fileText.hidden=snippet.hidden=swatch.hidden=true;
    status.textContent='';
  }
  function download(link:HTMLAnchorElement,blob:Blob,name:string){const url=URL.createObjectURL(blob);urls.push(url);link.href=url;link.download=name;link.hidden=false;}
  async function render(r:any,token:number){
    if(token!==version)return;
    const txt=String(r.text??'');
    const name=r.filename||def.filename||(txt.length>30000?'result.txt':undefined);
    if(r.snippet){
      get('[data-serp-title]').textContent=r.snippet.title;get('[data-serp-url]').textContent=r.snippet.url;get('[data-serp-description]').textContent=r.snippet.description;
      snippet.classList.toggle('mobile',r.snippet.mobile);snippet.hidden=false;output.hidden=true;
    }else if(r.diff){for(const line of txt.split('\n')){const span=document.createElement('span');span.textContent=line;span.className='change '+(/^(Added|Moved here)/.test(line)?'added':/^(Removed|Moved from)/.test(line)?'removed':'');output.append(span);}}
    else if(!r.files){output.textContent=txt.slice(0,30000)+(txt.length>30000?'\n… Preview limited to 30,000 characters. Download the result for the full text.':'');}
    if(r.matches&&citations){
      citations.hidden=false;
      for(const match of r.matches){
        const source=r.sources[match.sourceIndex],details=document.createElement('details'),summary=document.createElement('summary');
        details.className='citation';summary.textContent='Show '+source.name+' at passage '+match.part;
        const context=document.createElement('pre'),mark=document.createElement('mark');
        mark.textContent=source.text.slice(match.start,match.end);
        context.append((match.start>300?'…':'')+source.text.slice(Math.max(0,match.start-300),match.start),mark,source.text.slice(match.end,match.end+300)+(source.text.length>match.end+300?'…':''));
        details.append(summary,context);citations.append(details);
      }
    }
    if(r.swatch){swatch.style.background=r.swatch;swatch.hidden=false;}
    if(r.files){
      const {zipSync,strToU8}=await import('fflate');if(token!==version)return;
      files=r.files;pick.replaceChildren(...files.map((f,i)=>new Option(f.name,String(i))));group.hidden=false;fileText.hidden=false;output.hidden=true;
      pick.value='0';seeFile();
      const bytes=zipSync(Object.fromEntries(files.map(f=>[f.name,strToU8(f.text)])),{level:1});
      download(save,new Blob([bytes as BlobPart],{type:'application/zip'}),name);
    }else if(name){
      const type=r.bytes?'application/octet-stream':name.endsWith('.json')?'application/json;charset=utf-8':'text/plain;charset=utf-8';
      download(save,new Blob([r.bytes||txt],{type}),name);
    }
    if(r.map)download(map,new Blob([r.map],{type:'application/json'}),'private-alias-map.json');
    finish();panel.hidden=false;status.textContent=r.note||'Result ready.';heading.focus();
    if (save.hidden && map.hidden) reportToolResult(root);
    operation.success();
  }
  function seeFile(){const file=files[Number(pick.value)];if(file)fileText.textContent=file.text.slice(0,30000)+(file.text.length>30000?'\n… Preview limited to 30,000 characters.':'');}
  pick.addEventListener('change',seeFile);
  async function values(){
    const v:Record<string,any>={};let bytes=0;
    for(const f of def.fields){
      const el=input(f.key);
      if(f.kind==='files'||f.kind==='file'){
        const selected=Array.from((el as HTMLInputElement).files||[]);
        if(selected.length>30)throw new Error('Choose up to 30 files per run.');
        v.files=[];
        for(const file of selected){
          bytes+=file.size;if(bytes>5_000_000)throw new Error('Choose up to 5 MB of files.');
          if(f.kind==='file')v.binary=await file.arrayBuffer();
          else v.files.push({name:file.name,text:new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer())});
        }
      }else v[f.key]=el.value;
    }
    if([94,153,160,161].includes(rank)&&(v.input?.length||0)+(v.files||[]).reduce((n:number,f:any)=>n+f.text.length,0)>250000)throw new Error('Use up to 250,000 characters for this operation.');
    return v;
  }
  function error(message:string){finish();status.textContent=message;operation.error();}
  form.addEventListener('input',reset);form.addEventListener('change',reset);
  form.addEventListener('submit',async event=>{
    event.preventDefault();reset();const token=version;
    operation.start();
    running=true;run.disabled=true;cancel.hidden=false;status.textContent=[153,184].includes(rank)?'Loading the model from this site and processing on your device…':'Working…';
    try{
      const v=await values();if(token!==version)return;
      if(rank===89){const {sitemap}=await import('./remaining-text-web.mjs');if(token===version)await render(sitemap(v.input),token);return;}
      worker??=new Worker(new URL('./remaining-text-worker.ts',import.meta.url),{type:'module'});
      worker.onmessage=event=>{if(token!==version)return;if(event.data.error)error(event.data.error);else void render(event.data.result,token).catch(e=>{if(token===version)error(e.message);});};
      worker.onerror=e=>{if(token!==version)return;e.preventDefault();worker?.terminate();worker=undefined;error('Unable to run this operation. '+(e.message||'Try a smaller input.'));};
      timer=window.setTimeout(()=>{if(token===version){reset();error('Processing stopped at the time limit. Try a shorter or simpler input.');}},rank===128?1500:[153,184].includes(rank)?180000:30000);
      worker.postMessage({rank,values:v});
    }catch(e){if(token===version)error(e instanceof Error?e.message:'Could not read this input.');}
  });
  cancel.addEventListener('click',()=>{reset();status.textContent='Operation canceled.';run.focus();});
  sample.addEventListener('click',()=>{reset();const example=JSON.parse(sample.dataset.example!);form.reset();for(const [k,s] of Object.entries(example))input(k).value=String(s);form.requestSubmit();});
}
