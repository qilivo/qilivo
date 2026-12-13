import { PDFDocument, PDFDict, PDFName, PDFRef, StandardFonts, degrees, rgb } from 'pdf-lib';
import { reader, pageList, pageText, textItems, raster, imageBytes, visiblePage, openImage } from './pdf-read.mjs';
import { editableBlocks, replaceBlock } from './pdf-edit.mjs';
import { formulaRisk } from './csv-safety.mjs';
import { fontFor } from './pdf-fonts.mjs';

const load = bytes => PDFDocument.load(bytes, {updateMetadata:false});
const cleanName = name => name.replace(/\.[^.]+$/, '') || 'document';
const read = async file => new Uint8Array(await file.arrayBuffer());
const output = (name,data,type = 'application/pdf') => ({name,blob:new Blob([data],{type})});
const pdfOutput = async (name,doc) => output(name,await doc.save({updateFieldAppearances:false}));
const maybeAbort = signal => signal.throwIfAborted();

async function withReader(bytes, fn) {
  const pdf = await reader(bytes);
  try { return await fn(pdf); } finally { await pdf.loadingTask.destroy(); }
}

function bounded(number,min,max,label) {
  if (!Number.isFinite(number) || number < min || number > max) throw new Error(label + ' must be between ' + min + ' and ' + max + '.');
  return number;
}

function budget(count,max=300) {
  if (!count || count > max) throw new Error('Choose up to ' + max + ' pages for this operation.');
}

function tableRows(items) {
  const lines = [];
  for (const item of [...items].sort((a,b) => b.transform[5]-a.transform[5] || a.transform[4]-b.transform[4])) {
    const x=item.transform[4], y=item.transform[5], h=Math.max(1,item.height);
    let line = lines.at(-1);
    if (!line || Math.abs(line.y-y)>Math.max(2,h*.4)) { line={y,cells:[]}; lines.push(line); }
    line.cells.push({x, end:x+item.width, text:item.str.trim(), h});
  }
  const rows = lines.map(({cells}) => {
    const result = [];
    for (const cell of cells.sort((a,b)=>a.x-b.x)) {
      const previous=result.at(-1);
      if (previous && cell.x - previous.end < Math.max(3,cell.h*.8)) {
        previous.text += ' ' + cell.text; previous.end=Math.max(previous.end,cell.end);
      } else result.push({...cell});
    }
    return result;
  });
  const candidates = rows.filter(row=>row.length>=2 && row.length<=40);
  if (candidates.length<2) throw new Error('No aligned table found. Choose a page with at least two text rows and two columns.');
  const header=candidates.reduce((a,b)=>a.length>=b.length?a:b);
  const result=[];
  for (const row of candidates) {
    const values=Array(header.length).fill('');
    let aligned=true;
    for (const cell of row) {
      const nearest=header.reduce((i,h,j)=>Math.abs(h.x-cell.x)<Math.abs(header[i].x-cell.x)?j:i,0);
      if (values[nearest] || Math.abs(header[nearest].x-cell.x)>Math.max(20,cell.h*2)) { aligned=false; break; }
      values[nearest]=cell.text;
    }
    if (aligned) result.push(values);
  }
  if(result.length<2) throw new Error('Column positions vary too much to identify a table on this page.');
  return result;
}

export async function preparePdf(rank, file, pageNumber, signal) {
  const bytes=await read(file);
  if (rank===14) {
    const doc=await load(bytes); budget(doc.getPageCount());
    const blocks=editableBlocks(doc,{visibleOnly:true});
    if (!blocks.length) throw new Error('No editable text blocks found. Scanned pages and text saved as shapes cannot be edited.');
    return {blocks:blocks.map(({page,font,size,text})=>({page,font,size,text}))};
  }
  return withReader(bytes,async pdf=>{
    if(rank===13) {
      const number=bounded(pageNumber,1,pdf.numPages,'Page number');
      return {table:tableRows(await textItems(pdf,number)),count:pdf.numPages};
    }
    budget(pdf.numPages,60);
    const thumbs=[];
    for(let i=1;i<=pdf.numPages;i++){
      maybeAbort(signal);
      const page=await pdf.getPage(i), v=page.getViewport({scale:1});
      const {canvas}=await raster(pdf,i,128/Math.max(v.width,v.height));
      thumbs.push({number:i,url:canvas.toDataURL('image/jpeg',.73)});
      canvas.width=canvas.height=0;
    }
    return {thumbs};
  });
}

function metadata(doc) {
  const infoRef=doc.context.trailerInfo.Info;
  const info=infoRef ? doc.context.lookup(infoRef) : null;
  let streams=0;
  for(const [,obj] of doc.context.enumerateIndirectObjects()){
    const dict=obj instanceof PDFDict ? obj : obj.dict;
    if(dict && String(dict.get(PDFName.of('Type')))==='/Metadata') streams++;
  }
  return {properties:info instanceof PDFDict ? info.keys().map(key=>key.decodeText()) : [],streams};
}

function clearMetadata(doc) {
  const key=PDFName.of('Metadata'), remove=new Set();
  const info=doc.context.trailerInfo.Info;
  if(info instanceof PDFRef) remove.add(info);
  delete doc.context.trailerInfo.Info;
  for (const [ref,obj] of doc.context.enumerateIndirectObjects()) {
    const dict=obj instanceof PDFDict ? obj : obj.dict;
    if (!dict) continue;
    const child=dict.get(key);
    if(child instanceof PDFRef) remove.add(child);
    dict.delete(key);
    if(String(dict.get(PDFName.of('Type')))==='/Metadata') remove.add(ref);
  }
  for(const ref of remove) doc.context.delete(ref);
}

async function ocr(job,fn) {
  const {ocrWorker}=await import('./pdf-ocr.mjs');
  maybeAbort(job.signal);
  job.progress('Loading the local OCR engine and language data…');
  const worker=await ocrWorker(job.opts.language,job.progress);
  let stopped=false;
  const stop=()=>{if(!stopped){stopped=true;return worker.terminate();}};
  job.signal.addEventListener('abort',stop,{once:true});
  try {maybeAbort(job.signal);return await fn(worker);}
  finally {job.signal.removeEventListener('abort',stop);await stop();}
}

function tableCsv(rows) {
  if (!rows.length || !rows[0].length) throw new Error('Review at least one row before exporting.');
  return '\uFEFF'+rows.map(row=>row.map(cell=>{
    // Prevent values extracted from a document from becoming spreadsheet formulas.
    const safe=formulaRisk.test(cell) ? "'"+cell : cell;
    return '"'+safe.replaceAll('"','""')+'"';
  }).join(',')).join('\r\n');
}

async function packageOutputs(files,name) {
  if(files.length===1)return files;
  const {zipSync}=await import('fflate');
  const entries={};
  for(const file of files) entries[file.name]=new Uint8Array(await file.blob.arrayBuffer());
  return [output(name,zipSync(entries,{level:0}),'application/zip'),...files];
}

async function renderExport(job,bytes,base) {
  const {rank,opts,signal,progress}=job;
  return withReader(bytes,async pdf=>{
    const selected=rank===6 ? pageList('',pdf.numPages) : pageList(opts.pages,pdf.numPages);
    budget(selected.length,60);
    const out=rank===6 ? await PDFDocument.create() : null, files=[];
    let totalBytes=0;
    const dpi=rank===6 ? 144 : bounded(opts.dpi,36,300,'DPI');
    for(const number of selected) {
      maybeAbort(signal); progress('Rendering page '+number+'…');
      const {canvas,viewport}=await raster(pdf,number,dpi/72);
      const data=await imageBytes(canvas,rank===6?'image/png':'image/jpeg');
      totalBytes+=data.byteLength;
      if(totalBytes>100*1024*1024)throw new Error('The rendered pages exceed 100 MiB. Choose fewer pages or a lower DPI.');
      if(out){
        const page=out.addPage([viewport.width*72/dpi,viewport.height*72/dpi]);
        page.drawImage(await out.embedPng(data),{x:0,y:0,width:page.getWidth(),height:page.getHeight()});
        await out.flush();
      }else files.push(output(base+'-page-'+number+'.jpg',data,'image/jpeg'));
      canvas.width=canvas.height=0;
    }
    return {files:out?[await pdfOutput(base+'-flattened.pdf',out)]:await packageOutputs(files,base+'-images.zip')};
  });
}

async function compareFiles(left,right,signal,progress) {
  return withReader(left,a=>withReader(right,async b=>{
    const max=Math.max(a.numPages,b.numPages); budget(max,60);
    const differences=[], pairs=[];
    for(let i=1;i<=max;i++){
      maybeAbort(signal); progress('Comparing page '+i+'…');
      if(i>a.numPages || i>b.numPages){differences.push('Page '+i+(i>a.numPages?' added.':' removed.'));continue;}
      const [oldText,newText]=await Promise.all([pageText(a,i),pageText(b,i)]);
      const [pa,pb]=await Promise.all([a.getPage(i),b.getPage(i)]);
      const va=pa.getViewport({scale:1}),vb=pb.getViewport({scale:1});
      const scale=Math.min(1.5,1100/Math.max(va.width,va.height,vb.width,vb.height));
      const [ra,rb]=await Promise.all([raster(a,i,scale),raster(b,i,scale)]);
      const ca=ra.canvas,cb=rb.canvas; let changed=0;
      const sizesDiffer=va.width!==vb.width || va.height!==vb.height;
      if(ca.width===cb.width && ca.height===cb.height){
        const da=ca.getContext('2d').getImageData(0,0,ca.width,ca.height).data;
        const db=cb.getContext('2d').getImageData(0,0,cb.width,cb.height).data;
        for(let p=0;p<da.length;p+=4) if(da[p]!==db[p]||da[p+1]!==db[p+1]||da[p+2]!==db[p+2]) changed++;
      }
      if(oldText!==newText || sizesDiffer || changed){
        let line='Page '+i+' · '+(sizesDiffer?'page size changed':changed?changed+' rendered pixels differ':'rendered pixels match');
        if(oldText!==newText){
          let first=0;while(first<oldText.length && first<newText.length && oldText[first]===newText[first]) first++;
          const start=Math.max(0,first-24);
          line+='\nBefore: '+oldText.slice(start,first+100)+'\nAfter: '+newText.slice(start,first+100);
        } else line+=' · text matches';
        differences.push(line);
        if(pairs.length<3) pairs.push({page:i,before:ca.toDataURL('image/jpeg',.82),after:cb.toDataURL('image/jpeg',.82)});
      }
      ca.width=ca.height=cb.width=cb.height=0;
    }
    const text=differences.length?differences.join('\n\n'):'No differences found in the extracted text, page sizes or rendered pages.';
    return {text,pairs,files:[output('comparison.txt',text,'text/plain')]};
  }));
}

export async function operatePdf(job) {
  const {rank,files,opts,signal,progress}=job;
  const base=cleanName(files[0].name);
  if(rank===13) return {files:[output(base+'-table.csv',tableCsv(opts.table),'text/csv;charset=utf-8')]};
  if(rank===53) {
    const canvas=await openImage(files[0]);
    return ocr(job,async worker=>{
      const {data}=await worker.recognize(canvas);
      const text=data.text.trim();
      if(!text) throw new Error('No text recognized. Try a sharper image or choose another language.');
      return {text,editable:true,filename:base+'.txt'};
    });
  }
  if(rank===23 || rank===36){
    const out=await PDFDocument.create();
    if(rank===23 && files.length<2)throw new Error('Choose at least two PDFs to merge.');
    for(const file of files){
      maybeAbort(signal);
      if(rank===23){
        const source=await load(await read(file));budget(out.getPageCount()+source.getPageCount());
        for(const p of await out.copyPages(source,source.getPageIndices()))out.addPage(p);
      } else {
        const bytes=await read(file);
        if(bytes[0]!==255 || bytes[1]!==216) throw new Error('Choose JPEG photos for this tool.');
        const canvas=await openImage(file,true);
        const img=await out.embedJpg(await imageBytes(canvas,'image/jpeg',.95));
        const dims=opts.paper==='A4'?[595.28,841.89]:opts.paper==='Letter'?[612,792]:[img.width*.75,img.height*.75];
        const page=out.addPage(dims), s=Math.min(page.getWidth()/img.width,page.getHeight()/img.height);
        page.drawImage(img,{x:(dims[0]-img.width*s)/2,y:(dims[1]-img.height*s)/2,width:img.width*s,height:img.height*s});
        canvas.width=canvas.height=0;
      }
    }
    return {files:[await pdfOutput(rank===23?'merged.pdf':'photos.pdf',out)]};
  }
  const bytes=await read(files[0]);
  if(rank===6 || rank===35)return renderExport(job,bytes,base);
  if(rank===37) {
    if(files.length!==2)throw new Error('Choose two PDFs, one for each revision.');
    return compareFiles(bytes,await read(files[1]),signal,progress);
  }
  if(rank===28) return withReader(bytes,async pdf=>{
    budget(pdf.numPages);const sections=[];
    for(let i=1;i<=pdf.numPages;i++){
      maybeAbort(signal);const text=await pageText(pdf,i);
      sections.push('Page '+i+'\n'+(text||'[No readable text layer. Run OCR for this page.]'));
    }
    const text=sections.join('\n\n');
    return {text,files:[output(base+'.txt',text,'text/plain;charset=utf-8')]};
  });
  const doc=await load(bytes), count=doc.getPageCount();budget(count);
  if(rank===24 || rank===25){
    const groups=rank===25?[opts.order]:opts.pages.trim()?opts.pages.split(',').map(part=>pageList(part,count)):[...Array(count)].map((_,i)=>[i+1]);
    if(groups.some(group=>!group?.length))throw new Error('Include at least one page.');
    if(rank===24 && opts.pages.trim())pageList(opts.pages,count);
    const parts=[];
    let totalBytes=0;
    for(const group of groups){
      maybeAbort(signal);const out=await PDFDocument.create();
      for(const p of await out.copyPages(doc,group.map(n=>n-1)))out.addPage(p);
      parts.push(await pdfOutput(base+(rank===25?'-reordered':'-pages-'+group[0]+(group.length>1?'-'+group.at(-1):''))+'.pdf',out));
      totalBytes+=parts.at(-1).blob.size;
      if(totalBytes>100*1024*1024)throw new Error('The exported files exceed 100 MiB. Select fewer ranges at a time.');
    }
    return {files:await packageOutputs(parts,base+'-split.zip')};
  }
  if(rank===14){
    const block=editableBlocks(doc,{visibleOnly:true})[opts.block];
    if(!block)throw new Error('Choose an editable text block.');
    await replaceBlock(doc,block,opts.value);
    return {files:[await pdfOutput(base+'-edited.pdf',doc)]};
  }
  if(rank===46){
    const before=metadata(doc);clearMetadata(doc);
    const clean=await doc.save({updateFieldAppearances:false});
    const after=metadata(await load(clean));
    if(after.properties.length || after.streams) throw new Error('The copy still contains supported PDF metadata.');
    return {text:'Original document properties: '+(before.properties.join(', ')||'none')+'\nOriginal XMP streams: '+before.streams+'\nVerified copy properties: none\nVerified copy XMP streams: 0',files:[output(base+'-without-metadata.pdf',clean)]};
  }
  if(rank===11)return withReader(bytes,async pdf=>{
    const candidates=[];
    for(const number of pageList(opts.pages,count))if(!(await pageText(pdf,number)).trim()) candidates.push(number);
    if(!candidates.length)throw new Error('All selected pages already have a readable text layer.');
    budget(candidates.length,12);
    return ocr(job,async worker=>{
      const {addWords}=await import('./pdf-ocr.mjs'),font=await doc.embedFont(StandardFonts.Helvetica);
      let words=0;
      for(const number of candidates){
        maybeAbort(signal);progress('Recognizing page '+number+'…');
        const {canvas}=await raster(pdf,number,2);
        const {data}=await worker.recognize(canvas,{}, {blocks:true,text:true});
        words+=addWords(doc.getPage(number-1),font,data,canvas);
        canvas.width=canvas.height=0;
      }
      if(!words)throw new Error('No words recognized on the selected pages. Check the language or try a clearer scan.');
      return {text:words+' recognized words added to the text layer.',files:[await pdfOutput(base+'-searchable.pdf',doc)]};
    });
  });
  if(rank===26 || rank===27){
    const watermark=rank===27;
    if(watermark && !opts.value.trim())throw new Error('Enter watermark text.');
    // Watermark text beyond Western European letters is set in the bundled Unicode font.
    const font=watermark?await fontFor(doc,opts.value.trim()):await doc.embedFont(StandardFonts.Helvetica);
    const start=watermark?0:bounded(opts.start,0,999999,'First page number');
    const margin=watermark?0:bounded(opts.margin,0,144,'Margin');
    for(const [i,page] of doc.getPages().entries()){
      const frame=visiblePage(page), label=watermark?opts.value.trim():String(start+i), size=watermark?Math.min(48,frame.width*.8/Math.max(font.widthOfTextAtSize(label,1),.01)):12;
      if(size<3)throw new Error('Shorten the watermark text to fit the page.');
      const w=font.widthOfTextAtSize(label,size);
      if(!watermark && (margin*2+w>frame.width || margin*2+size>frame.height))throw new Error('Reduce the margin to fit the page size.');
      const x=watermark || opts.position.endsWith('center')?(frame.width-w)/2:opts.position.endsWith('left')?margin:frame.width-margin-w;
      const y=watermark?(frame.height-size)/2:opts.position.startsWith('top')?frame.height-margin-size:margin;
      page.drawText(label,{...frame.point(x,y),font,size,rotate:degrees(frame.angle),opacity:watermark?.3:1,color:rgb(.15,.15,.15)});
    }
    return {files:[await pdfOutput(base+(watermark?'-watermarked.pdf':'-numbered.pdf'),doc)]};
  }
  if(rank===42){
    const index=bounded(opts.page,1,count,'Page number')-1;
    if(!opts.signature)throw new Error('Choose a PNG or JPEG signature image.');
    const canvas=await openImage(opts.signature),image=await doc.embedPng(await imageBytes(canvas));
    const page=doc.getPage(index),frame=visiblePage(page);
    const width=bounded(opts.width,1,frame.width,'Signature width'),height=width*image.height/image.width;
    const x=bounded(opts.x,0,frame.width-width,'Distance from left'),top=bounded(opts.y,0,Math.max(0,frame.height-height),'Distance from top');
    if(height>frame.height)throw new Error('Reduce the signature width to fit this page.');
    page.drawImage(image,{...frame.point(x,frame.height-top-height),width,height,rotate:degrees(frame.angle)});
    return {files:[await pdfOutput(base+'-signed.pdf',doc)]};
  }
  throw new Error('This PDF operation is unavailable.');
}
