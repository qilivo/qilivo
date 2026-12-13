import { inspectJpeg, removeXmpGps, unsafeXmp } from './exif.mjs';
import { message } from './ui-language.mjs';
export function stripGps(bytes:Uint8Array) {
  // Buffer.slice() aliases the original, unlike Uint8Array.slice().
  const image=inspectJpeg(bytes), copy=new Uint8Array(bytes); let count=0;
  if(image.xmp.some(segment=>segment.unsupported))throw new Error(unsafeXmp);
  for(const block of image.blocks){
    if(block.unreadable)throw new Error('This EXIF layout cannot be safely edited.');
    let marker=block.start;while(copy[marker]===255)marker++;
    const base=marker+9, view=new DataView(copy.buffer,base,block.end-base);
    const le=view.getUint16(0)===0x4949;
    const u16=(p:number)=>view.getUint16(p,le),u32=(p:number)=>view.getUint32(p,le);
    const dirs=new Set<number>(),gpsDirs=new Set<number>(), erase:[number,number][]=[], protect:[number,number][]=[];
    const parents=new Map<number,number[]>(), widths=[0,1,1,2,4,8,1,1,2,4,8,4,8,4];
    const walk=(off:number,gps:boolean,depth:number)=>{
      if(!off)return;
      if(off<8||depth>12||dirs.size+gpsDirs.size>256||off+2>view.byteLength)throw new Error('Unsupported EXIF directory.');
      const visited=gps?gpsDirs:dirs;if(visited.has(off))return;visited.add(off);
      const n=u16(off),end=off+2+n*12+4;
      if(n>4096||end>view.byteLength)throw new Error('Invalid EXIF directory length.');
      (gps?erase:protect).push([off,end]);
      for(let k=0;k<n;k++){
        const e=off+2+k*12,t=u16(e),type=u16(e+2),length=u32(e+4)*widths[type];
        if(!type||!Number.isSafeInteger(length))throw new Error('Unsupported EXIF field type.');
        const addr=length>4?u32(e+8):e+8;
        if((length>4&&addr<8)||addr+length>view.byteLength)throw new Error('Invalid EXIF field offset.');
        // TIFF tag 700 is an embedded XMP packet. APP1 edits cannot change
        // its byte count without rewriting TIFF offsets and opaque maker notes.
        if(t===700&&!gps)throw new Error(unsafeXmp);
        if(length>4)(gps?erase:protect).push([addr,addr+length]);
        if(t===0x8825){
          if(gps||![4,13].includes(type)||u32(e+4)!==1||!u32(e+8))throw new Error('Unsupported GPS directory pointer.');
          (parents.get(off)??(parents.set(off,[]),parents.get(off)!)).push(k);
          count++;walk(u32(e+8),true,depth+1);
        }else if([0x8769,0xa005,0x014a].includes(t)&&[4,13].includes(type)){
          for(let j=0;j<u32(e+4);j++)walk(u32(addr+4*j),gps,depth+1);
        }
      }
      walk(u32(end-4),gps,depth+1);
    };
    walk(u32(4),false,0);
    if(erase.some(([a,b])=>protect.some(([c,d])=>a<d&&b>c)))throw new Error('GPS shares data with another EXIF field. This layout cannot be safely edited.');
    for(const [a,b] of erase)copy.fill(0,base+a,base+b);
    for(const [off,remove] of parents){
      const n=u16(off),next=u32(off+2+n*12); let kept=0;
      for(let i=0;i<n;i++)if(!remove.includes(i)){
        const from=base+off+2+12*i;copy.copyWithin(base+off+2+12*kept,from,from+12);kept++;
      }
      view.setUint16(off,kept,le);view.setUint32(off+2+12*kept,next,le);
      copy.fill(0,base+off+2+12*kept+4,base+off+2+12*n+4);
    }
  }
  // Editing software repeats the coordinates in XMP. Remove those properties as well.
  const cleaned=removeXmpGps(copy);
  const verified=inspectJpeg(cleaned.bytes);
  if(verified.blocks.some((b:any)=>b.unreadable||b.fields.some(([label]:string[])=>label==='GPS coordinates'))||verified.xmp.some(segment=>segment.gps||segment.unsupported))throw new Error('GPS verification failed.');
  const detail=message('EXIF GPS directories removed: {0}. EXIF blocks in the verified JPEG: {1}.',count,verified.blocks.length);
  const fromXmp=cleaned.removed?' '+message('GPS properties removed from XMP: {0}.',cleaned.removed):'';
  const other=verified.other.length?' '+message('Other metadata: {0}.',verified.other.join(', ')):'';
  return {bytes:cleaned.bytes,detail:detail+fromXmp+other};
}
function syncsafe(data:Uint8Array,pos:number){
  const a=data.slice(pos,pos+4);
  if(a.length!==4||a.some(v=>v>=128))throw new Error('Invalid ID3 size.');
  return a.reduce((n,v)=>n*128+v,0);
}
export function stripMp3(bytes:Uint8Array<ArrayBuffer>,mode:string){
  const four=(pos:number,n:number)=>String.fromCharCode(...bytes.subarray(pos,pos+n));
  const all=mode.startsWith('All'),cover=mode.includes('artwork')&&!all,parts:BlobPart[]=[];
  let at=0,end=bytes.length,removed=0;
  if(end>=128&&four(end-128,3)==='TAG')end-=128;
  if(end>=32&&four(end-32,8)==='APETAGEX')throw new Error('This file contains an unsupported APE tag. No copy was created.');
  while(four(at,3)==='ID3'){
    const major=bytes[at+3],flags=bytes[at+5],size=syncsafe(bytes,at+6),tail=at+10+size;
    if(![3,4].includes(major)||flags!==0||tail>end)throw new Error('Choose a standard ID3v2.3 or v2.4 MP3 without extended headers, global unsynchronization or footers.');
    if(all)removed++;
    else{
      const frames:Uint8Array<ArrayBuffer>[]=[];
      for(let pos=at+10;pos<tail&&bytes[pos];){
        const id=four(pos,4),n=major===4?syncsafe(bytes,pos+4):new DataView(bytes.buffer,bytes.byteOffset+pos+4,4).getUint32(0);
        if(!/^[A-Z0-9]{4}$/.test(id)||pos+10+n>tail)throw new Error('Cannot safely read this ID3 frame.');
        if(id===(cover?'APIC':'COMM'))removed++;else frames.push(bytes.subarray(pos,pos+10+n));
        pos+=10+n;
      }
      const len=frames.reduce((n,f)=>n+f.length,0),hdr=new Uint8Array(bytes.subarray(at,at+10));
      for(let j=0;j<4;j++)hdr[9-j]=Math.floor(len/128**j)%128;
      if(len){parts.push(hdr);for(const frame of frames)parts.push(frame);}
    }
    at=tail;
  }
  if(at+4>end||bytes[at]!==255||(bytes[at+1]&224)!==224)throw new Error('No recognizable MPEG audio frame found after the tags.');
  parts.push(bytes.subarray(at,end));
  if(end<bytes.length&&!all){const tag=new Uint8Array(bytes.subarray(end));if(!cover){const v11=tag[125]===0&&tag[126]!==0;tag.fill(0,97,v11?125:127);removed++;}parts.push(tag);}else if(end<bytes.length)removed++;
  return {blob:new Blob(parts,{type:'audio/mpeg'}),detail:removed+' tag or frame entries removed. Audio frames copied unchanged.'};
}
