import {audioVideo,options} from './remaining-media-options';
import { clearToolResult } from './support.mjs';
import { toolRun } from './tool-run.mjs';
import {localImage} from './media-common';
import {regions,type Result,type Values} from './remaining-media-regions';
import {validateCaptions,captions} from './remaining-media-speech';

export function initRemainingMedia(form:HTMLFormElement) {
  const operation=toolRun();
  const rank=Number(form.dataset.newmedia);
  const get=<T extends HTMLElement=HTMLElement>(a:string)=>form.querySelector<T>('[data-'+a+']')!;
  const input=get<HTMLInputElement>('input'), status=get('status'),output=get('output'),save=get<HTMLAnchorElement>('save'),run=get<HTMLButtonElement>('run'),cancel=get<HTMLButtonElement>('cancel');
  const edit=get<HTMLTextAreaElement>('edit'),order=get('order'),preview=get<HTMLMediaElement>('preview'),selection=get<HTMLCanvasElement>('selection');
  const field=(name:string)=>form.elements.namedItem(name) as HTMLInputElement;
  let files:File[]=[],controller:AbortController|undefined,blobUrl='',sourceUrl='',result:Result|undefined,sourceImage:HTMLImageElement|undefined,revision=0;
  function restore(){
    clearToolResult(form);
    controller?.abort();
    controller=undefined;
    run.disabled=false;
    cancel.hidden=true;
    revision++;
    if(blobUrl)URL.revokeObjectURL(blobUrl);
    blobUrl='';
    output.hidden=true;
    save.removeAttribute('href');
    get('display').replaceChildren();
    edit.value='';
    result=undefined;
    status.textContent='';
  }
  function clearPlayer(){if(preview){preview.pause();preview.removeAttribute('src');preview.load();get('player').hidden=true;}if(sourceUrl)URL.revokeObjectURL(sourceUrl);sourceUrl='';if(selection)get('photo').hidden=true;sourceImage=undefined;}
  function draw(){if(!selection||!sourceImage)return;const ctx=selection.getContext('2d')!,w=selection.width,h=selection.height;
    // Start from the source pixels, including transparency, after every edit.
    ctx.clearRect(0,0,w,h);
    ctx.drawImage(sourceImage,0,0,w,h);
    const fields=rank===129?['keep','erase']:rank===72?[]:['regions'];
    ctx.lineWidth=3;
    for(const key of fields){ctx.strokeStyle=key==='keep'?'#10ae5d':'#ff579e';try{for(const r of regions(field(key).value))ctx.strokeRect(r.x*w/100,r.y*h/100,r.w*w/100,r.h*h/100);}catch{}}
    if(rank===72){ctx.strokeStyle='#ff579e';const sx=w/sourceImage.naturalWidth,sy=h/sourceImage.naturalHeight;const asp=field('aspect').value.split(':').map(Number),cw=+field('width').value,ch=asp.length===2?cw*asp[1]/asp[0]:+field('height').value;ctx.strokeRect(+field('x').value*sx,+field('y').value*sy,cw*sx,ch*sy);}
  }
  function orderList(){if(!order)return;order.hidden=files.length<1;order.replaceChildren();
    files.forEach((f,i)=>{const li=document.createElement('li');li.append(f.name+' ');
      for(const [label,d] of [['Earlier',-1],['Later',1]] as const){const b=document.createElement('button');b.type='button';b.textContent=label;b.setAttribute('aria-label',label+': '+f.name);b.disabled=i+d<0||i+d>=files.length;b.onclick=()=>{restore();[files[i],files[i+d]]=[files[i+d],files[i]];orderList();order.querySelectorAll('li')[i+d].querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();};li.append(b);}order.append(li);});
  }
  input?.addEventListener('change',async()=>{restore();clearPlayer();files=Array.from(input.files??[]);orderList();const token=revision;
    if(files.length>16||files.reduce((s,f)=>s+f.size,0)>64*1024*1024){status.textContent='Choose up to 16 files and 64 MiB combined.';return;}
    if(!files[0])return;
    if(preview){sourceUrl=URL.createObjectURL(files[0]);preview.src=sourceUrl;get('player').hidden=false;}
    if(selection){try{const image=await localImage(files[0]);if(token!==revision)return;sourceImage=image;const ratio=Math.min(1,700/image.naturalWidth,500/image.naturalHeight);
      selection.width=Math.max(1,Math.round(image.naturalWidth*ratio));selection.height=Math.max(1,Math.round(image.naturalHeight*ratio));get('photo').hidden=false;draw();}catch{/* Processor provides a readable error for unsupported input. */}}
  });
  if(selection){let start:{x:number;y:number}|undefined;
    const position=(e:PointerEvent)=>{const b=selection.getBoundingClientRect();return{x:Math.max(0,Math.min(100,(e.clientX-b.left)/b.width*100)),y:Math.max(0,Math.min(100,(e.clientY-b.top)/b.height*100))};};
    selection.onpointerdown=e=>{start=position(e);selection.setPointerCapture(e.pointerId);};
    selection.onpointercancel=()=>{start=undefined;};
    selection.onpointerup=e=>{
      if(!start||!sourceImage)return;
      const from=start,end=position(e);start=undefined;
      if(from.x===end.x||from.y===end.y)return;
      restore();
      // Round the two edges outward independently so every selected pixel is covered.
      const bounds=(a:number,b:number,units:number)=>{
        const low=Math.floor(Math.min(a,b)*units/100),high=Math.ceil(Math.max(a,b)*units/100);
        return [low,high-low];
      };
      if(rank===72){
        const [x,width]=bounds(from.x,end.x,sourceImage.naturalWidth);
        const [y,height]=bounds(from.y,end.y,sourceImage.naturalHeight);
        field('x').value=String(x);field('y').value=String(y);
        field('width').value=String(width);field('height').value=String(height);
        field('aspect').value='Custom';
      }else{
        const [x,width]=bounds(from.x,end.x,100000),[y,height]=bounds(from.y,end.y,100000);
        const region=[x,y,width,height].map(value=>value/1000).join(',');
        const f=field(rank===129?get<HTMLSelectElement>('paint').value:'regions');
        f.value=(f.value.trim()?f.value.trim()+'\n':'')+region;
      }
      draw();
    };}
  form.addEventListener('input',e=>{if(e.target===input||e.target===edit)return;restore();draw();});
  for(const button of form.querySelectorAll<HTMLButtonElement>('[data-mark],[data-seek]'))button.onclick=()=>{const name=button.dataset.mark||button.dataset.seek!;if(!Number.isFinite(preview.duration)){status.textContent='This source cannot be previewed here. Set the interval in seconds.';return;}if(button.dataset.mark){restore();field(name).value=String(Math.round(preview.currentTime*100)/100);}else preview.currentTime=Number(field(name).value);};
  cancel.onclick=()=>{restore();status.textContent='Processing canceled.';};
  function setLink(blob:Blob){if(blobUrl)URL.revokeObjectURL(blobUrl);blobUrl=URL.createObjectURL(blob);save.href=blobUrl;save.download=result!.name;save.textContent='Download '+result!.name;save.hidden=false;}
  edit.addEventListener('input',()=>{if(!result)return;
    clearToolResult(form);
    try{if(!edit.value.trim())throw new Error('Enter some text before downloading.');const txt=result.editable==='captions'?captions(validateCaptions(edit.value),result.name.endsWith('.vtt')?'WebVTT':'SRT'):edit.value;setLink(new Blob([txt],{type:result.blob.type}));status.textContent='Edits ready to download.';}
    catch(e){save.removeAttribute('href');save.hidden=true;status.textContent=(e as Error).message;}
  });
  form.onsubmit=async e=>{e.preventDefault();restore();const token=revision;let work:AbortController|undefined;
    operation.start();
    try{if(rank!==88&&!files.length)throw new Error('Choose a source file.');
      if(files.length>16||files.reduce((s,f)=>s+f.size,0)>64*1024*1024)throw new Error('Choose up to 16 files and 64 MiB combined.');
      if(rank===141&&files.length<2)throw new Error('Choose at least two images.');
      for(const f of options[rank])if(f.type==='number'&&!field(f.key).checkValidity())throw new Error('Check '+f.label+'.');
      const values=Object.fromEntries(new FormData(form)) as Values;
      work=new AbortController();controller=work;run.disabled=true;cancel.hidden=false;status.textContent='Processing locally…';
      const processed=audioVideo.has(rank)?await (await import('./remaining-media-codec')).codecOp(rank,files,values,work.signal,s=>{if(token===revision)status.textContent=s;}):await (await import('./remaining-media-images')).imageOp(rank,files,values,work.signal);
      if(token!==revision)return;result=processed;setLink(result.blob);get('detail').textContent=result.detail||'';
      get('edit-label').hidden=!result.editable;
      if(result.editable){edit.value=await result.blob.text();if(token!==revision)return;}
      else if(result.blob.type.startsWith('image/')){const img=new Image();img.alt='Exported image preview';img.src=blobUrl;get('display').append(img);}
      else if(result.blob.type.startsWith('audio/')||['video/mp4','video/webm'].includes(result.blob.type)){const media=document.createElement(result.blob.type.startsWith('audio/')?'audio':'video');media.src=blobUrl;media.controls=true;media.setAttribute('aria-label','Export preview');get('display').append(media);}
      output.hidden=false;status.textContent='Result ready.';output.querySelector('h2')?.focus();
      operation.success();
    }catch(err){
      if(token!==revision)return;
      status.textContent=err instanceof Error?err.message:'The file could not be processed.';
      operation.error();
    }
    finally{if(token===revision){run.disabled=false;cancel.hidden=true;controller=undefined;}}
  };
}
