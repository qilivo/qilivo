import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { unzipSync } from 'fflate';
import QR from 'qrcode';
import jsQR from 'jsqr';
import {Input, BufferSource, ALL_FORMATS, EncodedPacketSink} from 'mediabunny';
import {remainingMedia} from '../src/data/remaining-media.ts';
import {exampleJpeg,inspectJpeg} from '../src/lib/exif.mjs';

const upload=(name,mimeType,bytes)=>({name,mimeType,buffer:Buffer.from(bytes)});
function tone(){
  const rate=16000,n=rate*2,bytes=Buffer.alloc(44+n*2);
  bytes.write('RIFF',0);bytes.writeUInt32LE(bytes.length-8,4);bytes.write('WAVEfmt ',8);bytes.writeUInt32LE(16,16);
  bytes.writeUInt16LE(1,20);bytes.writeUInt16LE(1,22);bytes.writeUInt32LE(rate,24);bytes.writeUInt32LE(rate*2,28);
  bytes.writeUInt16LE(2,32);bytes.writeUInt16LE(16,34);bytes.write('data',36);bytes.writeUInt32LE(2*n,40);
  for(let i=0;i<n;i++)bytes.writeInt16LE(Math.round(5000*Math.sin(2*Math.PI*i*170/rate)),44+i*2);
  return bytes;
}
function taggedMp3(){
  const title=Buffer.from('\x00Private title'),comment=Buffer.from('\x00eng\x00Private comment');
  const frames=[['TIT2',title],['COMM',comment]].map(([id,text])=>{const h=Buffer.alloc(10);h.write(id);h.writeUInt32BE(text.length,4);return Buffer.concat([h,text]);});
  const tag=Buffer.alloc(10);tag.write('ID3');tag[3]=3;tag[9]=frames.reduce((n,f)=>n+f.length,0);
  const frame=Buffer.alloc(417);frame.set([0xff,0xfb,0x90,0x64]);return {bytes:Buffer.concat([tag,...frames,frame,frame,frame]),audio:Buffer.concat([frame,frame,frame])};
}
async function tracks(bytes){
  const input=new Input({formats:ALL_FORMATS,source:new BufferSource(bytes)});
  try {
    const audio=await input.getPrimaryAudioTrack(),video=await input.getPrimaryVideoTrack();
    const v=video&&(await new EncodedPacketSink(video).getFirstPacket()),a=audio&&(await new EncodedPacketSink(audio).getFirstPacket());
    return {audio:audio?.codec,video:video?.codec,width:video?.displayWidth,v:v&&Buffer.from(v.data),a:a&&Buffer.from(a.data),duration:await input.computeDuration()};
  }finally{input.dispose();}
}
function gifInfo(bytes){
  assert.match(bytes.toString('ascii',0,6),/^GIF8[79]a$/);const width=bytes.readUInt16LE(6),frames=[];
  let pos=13+((bytes[10]&128)?(2**((bytes[10]&7)+1))*3:0),delay=0;
  function blocks(){while(pos<bytes.length&&bytes[pos])pos+=bytes[pos]+1;pos++;}
  while(pos<bytes.length){const marker=bytes[pos++];if(marker===0x3b)break;
    if(marker===0x21){const kind=bytes[pos++];if(kind===0xf9)delay=bytes.readUInt16LE(pos+2);blocks();}
    else if(marker===0x2c){const desc=bytes[pos+8];pos+=9+((desc&128)?(2**((desc&7)+1))*3:0);pos++;blocks();frames.push(delay);}
    else throw new Error('Invalid GIF block');}
  return {width,frames};
}
async function pixels(page,bytes,type='image/png'){
  return page.evaluate(async([data,type])=>{
    const url=URL.createObjectURL(new Blob([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],{type}));
    try{const image=new Image();image.src=url;await image.decode();
      const canvas=document.createElement('canvas');canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;
      const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);const {data:rgba}=ctx.getImageData(0,0,canvas.width,canvas.height);
      return {width:canvas.width,height:canvas.height,rgba:Array.from(rgba)};
    }finally{URL.revokeObjectURL(url);}
  },[Buffer.from(bytes).toString('base64'),type]);
}
const at=(img,x,y)=>img.rgba.slice((y*img.width+x)*4,(y*img.width+x)*4+4);
async function changedVideoPixels(page,original,exported,width){
  return page.evaluate(async({source,output,width})=>{
    const url=location.origin+'/remaining-media-assets/',{FFmpeg}=await import(url+'ffmpeg/classes.js'),ff=new FFmpeg();
    try{
      await ff.load({classWorkerURL:url+'ffmpeg/worker.js',coreURL:url+'ffmpeg-core.js',wasmURL:url+'ffmpeg-core.wasm'});
      for(const [name,data] of [['input',source],['output',output]])await ff.writeFile(name+'.mp4',Uint8Array.from(atob(data),c=>c.charCodeAt(0)));
      // Compare with the same H.264 encoding settings to isolate the visible edit.
      assertCode(await ff.exec(['-i','input.mp4','-an','-c:v','libx264','-preset','ultrafast','-pix_fmt','yuv420p','-threads','1','control.mp4']));
      const frames=[];
      for(const name of ['control','output']){assertCode(await ff.exec(['-i',name+'.mp4','-ss','0.25','-frames:v','1','-pix_fmt','gray','-f','rawvideo',name+'.bin']));frames.push(await ff.readFile(name+'.bin'));}
      const [before,after]=frames,height=after.length/width;
      let changed=0,center=0,outer=0;
      for(let i=0;i<before.length;i++)if(Math.abs(before[i]-after[i])>8){
        changed++;const x=i%width,y=Math.floor(i/width);
        if(x>=width*.25&&x<width*.75&&y>=height*.25&&y<height*.75)center++;
        else outer++;
      }
      return {changed,center,outer};
    }finally{ff.terminate();}
    function assertCode(code){if(code!==0)throw new Error('Could not independently decode the exported frame.');}
  },{source:original.toString('base64'),output:exported.toString('base64'),width});
}
export async function testRemainingMedia({page,origin,root,check}){
  const path=f=>join(root,'tests/remaining-media-samples',f);
  const wav=upload('tone.wav','audio/wav',tone()),garbled=taggedMp3();
  const mp4=upload('video.mp4','video/mp4',await readFile(join(root,'src/lib/media-samples/sample.mp4')));
  const reference=await tracks(mp4.buffer);
  const qrText='Qilivo private QR sample';
  const images=await page.evaluate(()=>{
    const results=[];
    for(const color of ['#e82436','#00a240']){
      const c=document.createElement('canvas');c.width=64;c.height=48;const x=c.getContext('2d');
      x.fillStyle='white';x.fillRect(0,0,64,48);x.fillStyle=color;x.fillRect(16,12,32,24);results.push(c.toDataURL().split(',')[1]);
    }return results;});
  const photos=images.map((v,i)=>upload('shape-'+i+'.png','image/png',Buffer.from(v,'base64')));
  const transparentPng=await page.evaluate(()=>{
    const c=document.createElement('canvas');c.width=56;c.height=42;
    const ctx=c.getContext('2d');
    ctx.fillStyle='#ff0000';ctx.fillRect(2,2,2,2);
    ctx.fillStyle='#00a240';ctx.fillRect(50,9,4,4);
    ctx.fillStyle='rgba(0,0,255,0.5)';ctx.fillRect(30,4,5,5);
    return c.toDataURL().split(',')[1];
  });
  const transparent=upload('transparency.png','image/png',Buffer.from(transparentPng,'base64'));
  await check('Moving a selection on a transparent PNG clears previous guides and preserves source alpha',async()=>{
    await page.goto(origin+'/en/image/redact-screenshot/');
    const form=page.locator('[data-newmedia="107"]'),selection=form.locator('[data-selection]');
    await form.locator('[data-input]').setInputFiles(transparent);await selection.waitFor();
    await form.locator('[name="regions"]').fill('0,0,75,100');
    const alpha=await selection.evaluate(c=>{
      const ctx=c.getContext('2d');
      return [[14,21],[32,6]].map(([x,y])=>ctx.getImageData(x,y,1,1).data[3]);
    });
    assert.deepEqual(alpha,[0,128]);
  });
  await check('Blurring a transparent PNG replaces sharp source pixels inside the mask only',async()=>{
    await page.goto(origin+'/en/image/blur-faces/');
    const form=page.locator('[data-newmedia="66"]');
    await form.locator('[data-input]').setInputFiles(transparent);
    await form.locator('[data-selection]').waitFor();
    await form.locator('[name="regions"]').fill('0,0,75,100');
    await form.locator('[name="mask"]').selectOption('Blur');
    await form.locator('[data-run]').click();
    const preview=form.locator('[data-display] img');
    await preview.waitFor();
    const [masked,untouched]=await preview.evaluate(async img=>{
      await img.decode();
      const c=document.createElement('canvas');c.width=img.naturalWidth;c.height=img.naturalHeight;
      const ctx=c.getContext('2d');ctx.drawImage(img,0,0);
      return [[2,2],[52,10]].map(([x,y])=>Array.from(ctx.getImageData(x,y,1,1).data));
    });
    assert.deepEqual(untouched,[0,162,64,255]);
    assert.ok(masked[3]<64,'Source pixel visible through blurred patch, alpha '+masked[3]);
  });
  await check('Image redaction drag covers the last row and column of the exported PNG', async()=>{
    const png=await page.evaluate(()=>{
      const c=document.createElement('canvas');c.width=2400;c.height=800;
      const ctx=c.getContext('2d');ctx.fillStyle='#00a240';ctx.fillRect(0,0,c.width,c.height);
      return c.toDataURL().split(',')[1];
    });
    await page.goto(origin+'/en/image/redact-screenshot/');
    const form=page.locator('[data-newmedia="107"]'),selection=form.locator('[data-selection]');
    await form.locator('[data-input]').setInputFiles(upload('edge.png','image/png',Buffer.from(png,'base64')));
    await selection.waitFor();await form.locator('[name="regions"]').fill('');
    await selection.scrollIntoViewIfNeeded();
    const b=await selection.boundingBox();
    await page.mouse.move(b.x+b.width*.8287,b.y+b.height*.4437);
    await page.mouse.down();
    await page.mouse.move(b.x+b.width+2,b.y+b.height+2);
    await page.mouse.up();
    await form.locator('[data-run]').click();
    const preview=form.locator('[data-display] img');
    await preview.waitFor();
    const samples=await preview.evaluate(async img=>{
      await img.decode();
      const canvas=document.createElement('canvas');canvas.width=1;canvas.height=1;
      const ctx=canvas.getContext('2d');
      return [[0,0],[2399,700],[2200,799],[2399,799]].map(([x,y])=>{
        ctx.drawImage(img,x,y,1,1,0,0,1,1);
        return Array.from(ctx.getImageData(0,0,1,1).data);
      });
    });
    assert.deepEqual(samples,[[0,162,64,255],[0,0,0,255],[0,0,0,255],[0,0,0,255]]);
  });
  const clip=new Set([63,81,84,100,101,112,113,137,139]),sound=new Set([92,95,96,97,138,175]);
  for(const [rank,route] of remainingMedia){
    await check('Media '+rank+' '+route,async()=>{
      await page.goto(origin+route,{waitUntil:'networkidle'}); const form=page.locator('[data-newmedia="'+rank+'"]');
      const field=key=>form.locator('[name="'+key+'"]'),detail=form.locator('[data-detail]');
      let file=clip.has(rank)?mp4:sound.has(rank)?wav:photos[0];
      if(rank===65)file=path('sensor.dng');
      if([67,124,141].includes(rank))file=photos;
      if(rank===82)file=upload('code.png','image/png',await QR.toBuffer(qrText));
      if(rank===87)file=join(root,'src/lib/media-samples/sample.webp');
      if(rank===130)file=upload('tagged.mp3','audio/mpeg',garbled.bytes);
      if(rank===134)file=upload('tagged.jpg','image/jpeg',exampleJpeg());
      if(rank===142||rank===149)file=path('speech.wav');
      if(rank===185)file=path('animation.gif');
      if(rank!==88)await form.locator('[data-input]').setInputFiles(file);
      const settings={
        67:{cell:'64'},72:{x:'16',y:'12',width:'16',height:'9'},76:{simulation:'Achromatopsia'},88:{text:qrText},
        95:{start:'.25',end:'.75'},96:{bitrate:'64'},97:{width:'64',height:'40'},100:{count:'2'},112:{start:'.25',end:'.75'},
        113:{width:'32',fps:'5'},130:{mode:'Only comments'},137:{width:'32'},141:{width:'64',duration:'.2'},149:{format:'WebVTT'},185:{width:'24',fps:'5'}
      };
      for(const [k,v] of Object.entries(settings[rank]||{})){const f=field(k);if(await f.evaluate(e=>e.tagName==='SELECT'))await f.selectOption(v);else await f.fill(v);}
      const run=async()=>{await form.locator('[data-run]').click();
        await page.waitForFunction(()=>{const f=document.querySelector('[data-newmedia]');return !f.querySelector('[data-run]').disabled && !!f.querySelector('[data-status]').textContent;},undefined,{timeout:180000});
        assert.equal(await form.locator('[data-output]').getAttribute('hidden'),null,await form.locator('[data-status]').innerText());};
      await run();
      async function result(){return Buffer.from(await form.locator('[data-save]').evaluate(async a=>Array.from(new Uint8Array(await(await fetch(a.href)).arrayBuffer()))));}
      const bytes=await result();assert.ok(bytes.length>0);
      if([63,92,96].includes(rank)){const t=await tracks(bytes);assert.equal(t.audio,'mp3');assert.ok(t.a.length>60);assert.ok(t.duration>.8);if(rank===96)assert.ok(bytes.length<wav.buffer.length);}
      if(rank===65){const img=await pixels(page,bytes,'image/jpeg');assert.equal(img.width,32);assert.ok(new Set(img.rgba).size>15);}
      if(rank===66||rank===107){const img=await pixels(page,bytes);const value=rank===66?25:0;assert.deepEqual(at(img,24,20),[value,value,value,255]);assert.deepEqual(at(img,0,0),[255,255,255,255]);}
      if(rank===67){const img=await pixels(page,bytes);assert.equal(img.width,128);assert.deepEqual(at(img,30,25),[232,36,54,255]);assert.deepEqual(at(img,95,25),[0,162,64,255]);}
      if(rank===72){const img=await pixels(page,bytes);assert.deepEqual([img.width,img.height],[16,9]);assert.deepEqual(at(img,5,5),[232,36,54,255]);}
      if(rank===76){const img=await pixels(page,bytes),px=at(img,30,20);assert.ok(px[0]>0&&px[0]===px[1]&&px[1]===px[2]);}
      if(rank===81){const t=await tracks(bytes);assert.equal(t.video,reference.video);assert.deepEqual(t.v,reference.v);assert.match(await detail.innerText(),/no custom tags/i);}
      if(rank===82)assert.equal(bytes.toString(),qrText);
      if(rank===84||rank===101||rank===112||rank===137||rank===139){const t=await tracks(bytes);assert.equal(t.video,'avc');assert.equal(t.audio,'aac');assert.ok(t.v.length>0);if(rank===112)assert.ok(t.duration<.65&&t.duration>.4);if(rank===137)assert.equal(t.width,32);if(rank===139)assert.deepEqual(t.v,reference.v);}
      if(rank===84||rank===101){const diff=await changedVideoPixels(page,mp4.buffer,bytes,reference.width);assert.ok(diff.changed>5,JSON.stringify(diff));if(rank===84)assert.ok(diff.center>diff.outer,JSON.stringify(diff));}
      if(rank===137){await field('encoder').selectOption('VP8 · WebM');await run();const t=await tracks(await result());assert.equal(t.video,'vp8');assert.equal(t.audio,'opus');assert.equal(t.width,32);assert.ok(t.v.length>0);}
      if(rank===87){const img=await pixels(page,bytes,'image/jpeg');assert.equal(bytes.readUInt16BE(),0xffd8);assert.ok(img.width>0&&img.height>0);}
      if(rank===88){const img=await pixels(page,bytes);assert.equal(jsQR(Uint8ClampedArray.from(img.rgba),img.width,img.height)?.data,qrText);}
      if([95,138,175].includes(rank)){const pos=bytes.indexOf('data');assert.ok(pos>15);const len=bytes.readUInt32LE(pos+4);const pcm=Array.from({length:len/2},(_,i)=>bytes.readInt16LE(pos+8+2*i));
        if(rank===95)assert.equal(pcm.length,8000);
        if(rank===138)assert.ok(Math.abs(Math.max(...pcm)-32767*10**(-1/20))<3);
        if(rank===175){assert.equal(pcm.length,32000);assert.ok(pcm.slice(0,4000).every(n=>n===0));assert.ok(pcm.slice(4100,4300).some(n=>n>4000));}}
      if(rank===97){const img=await pixels(page,bytes);assert.deepEqual([img.width,img.height],[64,40]);assert.deepEqual(at(img,25,20),[40,81,61,255]);assert.deepEqual(at(img,25,0),[255,255,255,255]);}
      if(rank===100||rank===133){const members=Object.values(unzipSync(bytes));assert.equal(members.length,rank===100?2:4);for(const p of members){const img=await pixels(page,p);assert.equal(img.width,rank===100?reference.width:32);}}
      if(rank===113||rank===141||rank===185){const f=gifInfo(bytes);assert.equal(f.width,rank===141?64:rank===185?24:32);assert.ok(f.frames.length>=2);if(rank===141)assert.deepEqual(f.frames,[20,20]);}
      if(rank===124){const img=await pixels(page,bytes);assert.deepEqual(at(img,25,20),[224,0,136,255]);assert.match(await detail.innerText(),/768 of 3072/);}
      if(rank===129){const img=await pixels(page,bytes);assert.ok(at(img,1,1)[3]<16);assert.ok(at(img,30,20)[3]>240);
        await field('method').selectOption('Uniform background');await field('erase').fill('40,40,5,5');await run();
        const flat=await pixels(page,await result());assert.equal(at(flat,1,1)[3],0);assert.equal(at(flat,27,20)[3],0);assert.deepEqual(at(flat,30,20),[232,36,54,255]);}
      if(rank===130){assert.ok(bytes.includes('Private title'));assert.ok(!bytes.includes('Private comment'));assert.deepEqual(bytes.subarray(-garbled.audio.length),garbled.audio);}
      if(rank===134){const jpg=inspectJpeg(bytes);assert.ok(jpg.blocks[0].fields.some(([k])=>k==='Camera model'));assert.ok(!jpg.blocks[0].fields.some(([k])=>k==='GPS coordinates'));assert.deepEqual(bytes.subarray(jpg.blocks[0].end),Buffer.from(exampleJpeg()).subarray(jpg.blocks[0].end));}
      if(rank===142||rank===149){const text=bytes.toString();assert.match(text,/\b(one|two|three|four|five|six|seven|eight|nine)\b/i);assert.match(text,/\d\d:\d\d:\d\d/);
        if(rank===149)assert.match(text,/^WEBVTT/);const edited=text.replace(/\b(one|two|three|four|five|six|seven|eight|nine)\b/i,'reviewed');await form.locator('[data-edit]').fill(edited);assert.match((await result()).toString(),/reviewed/);}
    });
  }
}
