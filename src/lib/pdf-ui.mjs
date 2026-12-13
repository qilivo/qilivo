import { clearToolResult, reportToolResult } from './support.mjs';
import { toolRun } from './tool-run.mjs';

const numeric = new Set(['page','start','margin','width','x','y','dpi','block']);
const preparation = new Set([13,14,25]);

export function initPdfTool(root) {
  const operation = toolRun();
  const el = selector => root.querySelector(selector);
  const rank=Number(root.dataset.pdfTool);
  const input=el('[data-pdf-file]'), second=el('[data-second]'), signature=el('[data-signature]');
  const run=el('[data-pdf-run]'),cancel=el('[data-cancel]'),status=el('[data-pdf-status]'),result=el('[data-pdf-result]');
  const links=el('[data-downloads]'), report=el('[data-report]'), edit=el('[data-editable]');
  const table=el('[data-table]'),block=el('[data-opt="block"]');
  let files=[], order=[], prepared, controller, editableName, urls=[];

  function clearOutput() {
    clearToolResult(root);
    urls.forEach(URL.revokeObjectURL);
    urls=[]; links.replaceChildren();
    result.hidden=true; report.hidden=true; report.textContent='';
    el('[data-pairs]').replaceChildren();el('[data-transcription]').hidden=true;
    editableName=undefined; edit.value='';
  }
  function options(){
    const opts={};
    for(const input of root.querySelectorAll('[data-opt]')){
      const key=input.dataset.opt;
      opts[key]=numeric.has(key) ? (input.value.trim() ? Number(input.value) : NaN) : input.value;
    }
    opts.signature=signature?.files[0];
    opts.order=order.filter(p=>p.included).map(p=>p.number);
    if(table)opts.table=table.value.replace(/\r\n?/g,'\n').split('\n').filter(row=>row.trim()).map(row=>row.split('\t'));
    return opts;
  }
  function enable(){
    const enough=files.length>0 && (rank!==23 || files.length>=2) && (rank!==37 || (input.files.length && second.files.length));
    run.disabled=!!controller || !enough || (preparation.has(rank) && !prepared) || (rank===42 && !signature.files.length);
    cancel.hidden=!controller;
  }
  function stop(){
    controller?.abort();
    controller=undefined;
    status.textContent='';
    clearOutput();
    enable();
  }
  function showError(error){
    const text=error instanceof Error ? error.message : String(error);
    status.textContent=/password|encrypted/i.test(text)?'Choose an unlocked PDF to continue.':text;
  }
  function validateFiles(){
    const all=signature?.files[0]?[...files,signature.files[0]]:files;
    if(all.some(file=>file.size>25*1024*1024))throw new Error('Choose files up to 25 MiB each.');
    if(all.length>30 || all.reduce((sum,f)=>sum+f.size,0)>100*1024*1024)throw new Error('Choose up to 30 files totalling no more than 100 MiB.');
  }
  function orderList(container,items,thumbnails=false) {
    container.replaceChildren();
    items.forEach((item,index)=>{
      const li=document.createElement('li'), label=thumbnails?'Page '+item.number:item.name;
      if(thumbnails){
        const img=document.createElement('img');img.src=item.url;img.alt='';li.append(img);
        const toggle=document.createElement('label'),box=document.createElement('input');
        box.type='checkbox';box.checked=item.included;
        box.addEventListener('change',()=>{stop();item.included=box.checked;});
        toggle.append(box,'Include '+label.toLowerCase());li.append(toggle);
      }else{
        const name=document.createElement('span');name.textContent=label;li.append(name);
      }
      const buttons=document.createElement('div');
      for(const [offset,word] of [[-1,'up'],[1,'down']]){
        const button=document.createElement('button');button.type='button';button.textContent='Move '+word;
        button.className='order-button';button.setAttribute('aria-label','Move '+label+' '+word);
        const newIndex=index+offset;button.disabled=newIndex<0 || newIndex>=items.length;
        button.addEventListener('click',()=>{
          stop();[items[index],items[newIndex]]=[items[newIndex],items[index]];
          orderList(container,items,thumbnails);
          const moved=container.children[newIndex];
          moved.querySelector('button:not(:disabled)')?.focus();
          status.textContent=label+' moved to position '+(newIndex+1)+'.';
        });
        buttons.append(button);
      }
      li.append(buttons);container.append(li);
    });
  }
  async function prepare(){
    stop();prepared=undefined;order=[];
    el('[data-thumbs]')?.replaceChildren();
    if(table){table.value='';el('[data-table-review]').hidden=true;}
    if(block){block.replaceChildren();el('[data-opt="value"]').value='';}
    enable();if(!files.length)return;
    const token=controller=new AbortController();enable();status.textContent='Reading the PDF…';
    try{
      validateFiles();
      const {preparePdf}=await import('./pdf-operations.mjs');
      const data=await preparePdf(rank,files[0],options().page,token.signal);
      if(token.signal.aborted)return;
      prepared=data;
      if(table){
        table.value=data.table.map(row=>row.map(text=>text.replace(/[\t\r\n]+/g,' ')).join('\t')).join('\n');
        el('[data-table-review]').hidden=false;
        status.textContent=data.table.length+' rows detected. Review the table before saving.';
      }
      if(block){
        data.blocks.forEach((b,index)=>block.add(new Option('Page '+(b.page+1)+' · '+b.font+' '+b.size+' pt · '+b.text.slice(0,100),String(index))));
        el('[data-opt="value"]').value=data.blocks[0].text;
        status.textContent=data.blocks.length+' editable text blocks found.';
      }
      if(rank===25){
        order=data.thumbs.map(p=>({...p,included:true}));orderList(el('[data-thumbs]'),order,true);
        status.textContent=order.length+' pages ready to arrange.';
      }
    } catch(error){if(!token.signal.aborted)showError(error);}
    finally {if(controller===token){controller=undefined;enable();}}
  }
  function changed(){
    stop();files=[...input.files,...(second?.files??[])];
    if(el('[data-file-order]'))orderList(el('[data-file-order]'),files);
    if(preparation.has(rank))void prepare();else enable();
  }
  function addDownload(file){
    const a=document.createElement('a');const url=URL.createObjectURL(file.blob);urls.push(url);
    a.href=url;a.download=file.name;a.textContent='Download '+file.name;a.className='button secondary';links.append(a);
  }
  function updateTextDownload(){
    clearToolResult(root);
    urls.forEach(URL.revokeObjectURL);urls=[];links.replaceChildren();
    if(editableName)addDownload({name:editableName,blob:new Blob([edit.value],{type:'text/plain;charset=utf-8'})});
  }
  input.addEventListener('change',changed);second?.addEventListener('change',changed);
  signature?.addEventListener('change',()=>{stop();enable();});
  el('[data-review]')?.addEventListener('click',prepare);
  for(const control of root.querySelectorAll('[data-opt]'))control.addEventListener('input',()=>{
    stop();
    if(rank===13 && control.dataset.opt==='page'){prepared=undefined;el('[data-table-review]').hidden=true;enable();}
    if(control===block && prepared)el('[data-opt="value"]').value=prepared.blocks[Number(block.value)].text;
  });
  table?.addEventListener('input',stop);edit.addEventListener('input',updateTextDownload);
  cancel.addEventListener('click',()=>{stop();status.textContent='Operation cancelled.';input.focus();});
  run.addEventListener('click',async ()=>{
    stop();
    const token=controller=new AbortController();enable();status.textContent='Processing on this device…';
    operation.start();
    try{
      validateFiles();const opts=options();
      if(Object.values(opts).some(value=>typeof value==='number' && !Number.isFinite(value)))throw new Error('Enter a number in each required numeric field.');
      for(const key of ['page','start','block'])if(key in opts && !Number.isInteger(opts[key]))throw new Error('Enter a whole number for '+key+'.');
      const {operatePdf}=await import('./pdf-operations.mjs');
      token.signal.throwIfAborted();
      const out=await operatePdf({rank,files:[...files],opts,signal:token.signal,progress:message=>{if(!token.signal.aborted)status.textContent=message;}});
      if(token.signal.aborted)return;
      if(out.editable){edit.value=out.text;editableName=out.filename;el('[data-transcription]').hidden=false;updateTextDownload();}
      else if(out.text){report.textContent=out.text;report.hidden=false;}
      for(const pair of out.pairs??[])for(const side of ['before','after']){
        const fig=document.createElement('figure'),caption=document.createElement('figcaption'),img=document.createElement('img');
        caption.textContent='Page '+pair.page+' · '+(side==='before'?'original':'revised');img.src=pair[side];img.alt=caption.textContent;
        fig.append(caption,img);el('[data-pairs]').append(fig);
      }
      for(const file of out.files??[])addDownload(file);
      result.hidden=false;status.textContent='Ready.';el('[data-pdf-heading]').focus();
      if (!links.childElementCount) reportToolResult(root);
      operation.success();
    }catch(error){
      if(!token.signal.aborted){showError(error);operation.error();}
    }
    finally{if(controller===token){controller=undefined;enable();}}
  });
  enable();
}
