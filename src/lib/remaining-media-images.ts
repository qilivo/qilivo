import {makeCanvas,canvasBlob,localImage,nameStem} from './media-common';
import {zipSync} from 'fflate';
import {regions,type Values,type Result} from './remaining-media-regions';
function box(r:{x:number;y:number;w:number;h:number},w:number,h:number){
  const x=Math.floor(r.x*w/100),y=Math.floor(r.y*h/100);
  return {x,y,w:Math.ceil((r.x+r.w)*w/100)-x,h:Math.ceil((r.y+r.h)*h/100)-y};
}
export async function imageOp(rank:number,files:File[],v:Values,signal:AbortSignal):Promise<Result>{
  if(rank===88){
    if(!v.text.trim()||v.text.length>2500)throw new Error('Use 1–2,500 characters and reduce the input if the QR capacity is exceeded.');
    const QR=(await import('qrcode')).default;const canvas=makeCanvas(256,256);
    const ecc=v.ecc==='L'||v.ecc==='Q'||v.ecc==='H'?v.ecc:'M';
    await QR.toCanvas(canvas,v.text,{width:512,errorCorrectionLevel:ecc,margin:+v.margin});
    return {blob:await canvasBlob(canvas,'image/png'),name:'qr-code.png'};
  }
  const file=files[0],stem=nameStem(file);
  if(rank===134){const {stripGps}=await import('./remaining-media-metadata'); const out=stripGps(new Uint8Array(await file.arrayBuffer()));return {blob:new Blob([out.bytes],{type:'image/jpeg'}),name:stem+'-without-exif-gps.jpg',detail:out.detail};}
  if(rank===65){
    const libUrl='/remaining-media-assets/libraw/index.js';
    const {default:LibRaw}=await import(/* @vite-ignore */ libUrl);
    const raw=new LibRaw(),cancel=()=>raw.dispose();signal.addEventListener('abort',cancel,{once:true});
    try{
      const userFlip=({'Camera orientation':-1,'Rotate 90° clockwise':6,'Rotate 180°':3,'Rotate 90° counterclockwise':5} as Record<string,number>)[v.orientation];
      const half=v.size!=='Full size';
      await raw.open(new Uint8Array(await file.arrayBuffer()),{halfSize:half,userFlip,outputColor:1,outputBps:8,useCameraWb:true,expCorrec:true,expShift:2**(+v.ev),noAutoBright:true});
      const rgb=await raw.imageData();
      signal.throwIfAborted();
      if(!rgb||rgb.bits!==8||rgb.colors<1||rgb.data.length<rgb.width*rgb.height*rgb.colors)throw new Error('Unable to develop the sensor data in this file.');
      const canvas=makeCanvas(rgb.width,rgb.height),ctx=canvas.getContext('2d')!;
      try {
        // A strip of rows replaces a second full-size RGBA buffer.
        const rows=Math.min(128,rgb.height),pixels=ctx.createImageData(rgb.width,rows);
        const out=pixels.data,source=rgb.data,colors=rgb.colors,green=Math.min(1,colors-1),blue=Math.min(2,colors-1);
        for(let y=0;y<rgb.height;y+=rows){
          const length=rgb.width*Math.min(rows,rgb.height-y);
          for(let i=0,p=y*rgb.width*colors,q=0;i<length;i++,p+=colors,q+=4){
            out[q]=source[p];out[q+1]=source[p+green];out[q+2]=source[p+blue];out[q+3]=255;
          }
          ctx.putImageData(pixels,0,y);
        }
        return {blob:await canvasBlob(canvas,'image/jpeg',.92),name:stem+'.jpg',detail:half?'sRGB, half-resolution RAW development · '+rgb.width+' × '+rgb.height+' px.':'sRGB, full-resolution RAW development · '+rgb.width+' × '+rgb.height+' px.'};
      } finally { canvas.width=canvas.height=1; }
    }finally{signal.removeEventListener('abort',cancel);raw.dispose();}
  }
  if(rank===87){
    const bytes=new Uint8Array(await file.slice(0,12).arrayBuffer()); if(String.fromCharCode(...bytes.slice(8,12))!=='WEBP')throw new Error('Choose a WebP image.');
  }
  const bitmap=await localImage(file),w=bitmap.naturalWidth,h=bitmap.naturalHeight;
  // Cropping, tiling and contact sheets draw directly from the source image.
  const direct=[67,72,133].includes(rank);
  let canvas=makeCanvas(direct?1:w,direct?1:h,{willReadFrequently:true}),ctx=canvas.getContext('2d',{willReadFrequently:true})!;
  try {
  if(rank===87){ctx.fillStyle=v.background;ctx.fillRect(0,0,w,h);}
  if(!direct)ctx.drawImage(bitmap,0,0);
  let detail='',suffix='copy';
  if(rank===82){
    const {default:jsQR}=await import('jsqr');const px=ctx.getImageData(0,0,w,h),code=jsQR(px.data,w,h);
    if(!code)throw new Error('No readable QR code found. Try a clearer image with a visible white border.');
    return {blob:new Blob([code.data],{type:'text/plain;charset=utf-8'}),name:'qr-content.txt',editable:'text',detail:'Decoded text. Links have not been opened.'};
  }
  if(rank===66||rank===107){
    const selected=regions(v.regions);if(!selected.length)throw new Error('Select at least one region.');
    for(const r of selected){const a=box(r,w,h);if(v.mask==='Blur'){
      // Keep the blur proportional to the region. Opaque masks remain preferable
      // for private content because blur cannot guarantee concealment.
      const step=Math.max(14,Math.ceil(Math.max(a.w,a.h)/8));
      const small=makeCanvas(Math.max(1,Math.round(a.w/step)),Math.max(1,Math.round(a.h/step))),sctx=small.getContext('2d')!;
      sctx.imageSmoothingEnabled=true;sctx.imageSmoothingQuality='high';
      sctx.drawImage(canvas,a.x,a.y,a.w,a.h,0,0,small.width,small.height);
      // Replace the selected region so translucent blur cannot reveal the sharp original beneath it.
      ctx.clearRect(a.x,a.y,a.w,a.h);
      ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';ctx.drawImage(small,a.x,a.y,a.w,a.h);
    }else{ctx.fillStyle=v.color;ctx.fillRect(a.x,a.y,a.w,a.h);}}
    suffix='masked';detail=selected.length+' region(s) flattened into the pixels.';
  }else if(rank===67){
    const cols=Math.min(+v.columns,files.length),cell=+v.cell,photoHeight=Math.round(cell*.75),caption=28,rows=Math.ceil(files.length/cols);
    canvas=makeCanvas(cols*cell,rows*(photoHeight+caption));ctx=canvas.getContext('2d')!;
    ctx.fillStyle=v.background;ctx.fillRect(0,0,canvas.width,canvas.height);
    for(const [i,f] of files.entries()){signal.throwIfAborted();const im=i?await localImage(f):bitmap;const ratio=Math.min((cell-8)/im.naturalWidth,(photoHeight-8)/im.naturalHeight),x=(i%cols)*cell,y=Math.floor(i/cols)*(photoHeight+caption);
      ctx.drawImage(im,x+(cell-im.naturalWidth*ratio)/2,y+(photoHeight-im.naturalHeight*ratio)/2,im.naturalWidth*ratio,im.naturalHeight*ratio);
      if(i)im.removeAttribute('src');
      ctx.fillStyle='#ffffff';ctx.fillRect(x,y+photoHeight,cell,caption);ctx.fillStyle='#142018';ctx.font='14px sans-serif';ctx.fillText(f.name,x+5,y+photoHeight+19,cell-10);}
    suffix='contact-sheet';
  }else if(rank===72){
    const x=+v.x,y=+v.y,width=+v.width;let height=+v.height;
    if(v.aspect!=='Custom'){const [aw,ah]=v.aspect.split(':').map(Number);height=Math.round(width*ah/aw);}
    if(x+width>w||y+height>h||height<1)throw new Error('The crop is outside the original '+w+' × '+h+' px.');
    canvas=makeCanvas(width,height);canvas.getContext('2d')!.drawImage(bitmap,x,y,width,height,0,0,width,height);suffix='crop';
  }else if(rank===76){
    const coefficients:Record<string,number[]>={Deuteranopia:[.367322,.860646,-.227968,.280085,.672501,.047413,-.01182,.04294,.968881],Protanopia:[.152286,1.052583,-.204868,.114503,.786281,.099216,-.003882,-.048116,1.051998],Tritanopia:[1.255528,-.076749,-.178779,-.078411,.930809,.147602,.004733,.691367,.3039],Achromatopsia:[.2126,.7152,.0722,.2126,.7152,.0722,.2126,.7152,.0722]};
    const matrix=coefficients[v.simulation],px=ctx.getImageData(0,0,w,h),linear=Array.from({length:256},(_,i)=>i/255<=.04045?i/(255*12.92):((i/255+.055)/1.055)**2.4);
    for(let i=0;i<px.data.length;i+=4){const r=linear[px.data[i]],g=linear[px.data[i+1]],b=linear[px.data[i+2]];
      for(let c=0;c<3;c++){const j=c*3,n=Math.max(0,Math.min(1,matrix[j]*r+matrix[j+1]*g+matrix[j+2]*b));px.data[i+c]=255*(n<=.0031308?12.92*n:1.055*n**(1/2.4)-.055);}}
    ctx.putImageData(px,0,0);suffix=v.simulation.toLowerCase();
  }else if(rank===124){
    if(files.length!==2)throw new Error('Choose two images to compare.');const other=await localImage(files[1]);
    let changed=0;
    try {
      if(other.naturalWidth!==w||other.naturalHeight!==h)throw new Error('Choose images with matching pixel dimensions.');
      const threshold=+v.threshold;
      // Compare strips in place instead of retaining two full-size ImageData buffers.
      for(let y=0;y<h;y+=128){
        const rows=Math.min(128,h-y),before=ctx.getImageData(0,y,w,rows);
        ctx.clearRect(0,y,w,rows);
        ctx.drawImage(other,0,y,w,rows,0,y,w,rows);
        const a=before.data,b=ctx.getImageData(0,y,w,rows).data;
        for(let i=0;i<a.length;i+=4){
          let delta=0;
          for(let j=0;j<4;j++)delta=Math.max(delta,Math.abs(a[i+j]-b[i+j]));
          if(delta>threshold){a[i]=224;a[i+1]=0;a[i+2]=136;changed++;}
          else {a[i]=a[i+1]=a[i+2]=165+.32*(a[i]+a[i+1]+a[i+2])/3;}
          a[i+3]=255;
        }
        ctx.putImageData(before,0,y);
      }
    } finally { other.removeAttribute('src'); }
    detail=changed+' of '+w*h+' pixels differ.';suffix='diff';
  }else if(rank===129){
    const px=ctx.getImageData(0,0,w,h),src=px.data,mask=new Uint8Array(w*h);
    if(v.method==='Object detection (U²-NetP)'){
      const {foregroundMask}=await import('./remaining-media-segment');
      const alpha=await foregroundMask(bitmap,signal);
      for(let i=0;i<mask.length;i++)mask[i]=alpha[i*4+3];
    }else{
    const step=Math.max(1,Math.floor((w+h)/2000)),bins=new Map<number,{r:number;g:number;b:number;n:number}>();
    function train(i:number){const r=src[i],g=src[i+1],b=src[i+2],key=(r>>5)*64+(g>>5)*8+(b>>5),bin=bins.get(key)??{r:0,g:0,b:0,n:0};bin.r+=r;bin.g+=g;bin.b+=b;bin.n++;bins.set(key,bin);}
    for(let x=0;x<w;x+=step){train(x*4);train(((h-1)*w+x)*4);}for(let y=0;y<h;y+=step){train(y*w*4);train((y*w+w-1)*4);}
    // The backdrop is the most common colour on the frame edge and its shades. A subject
    // that touches the edge leaves its colours there too: they count as backdrop only
    // when they resemble the main colour or cover a large part of the edge.
    const ranked=[...bins.values()].sort((a,b)=>b.n-a.n),edge=ranked.reduce((n,b)=>n+b.n,0),shade=(b:{r:number;g:number;b:number;n:number})=>[b.r/b.n,b.g/b.n,b.b/b.n];
    const apart=(a:number[],b:number[])=>(a[0]-b[0])**2+(a[1]-b[1])**2+(a[2]-b[2])**2;
    const main=shade(ranked[0]),near=Math.max(64,2*+v.sensitivity)**2;
    // One flat area may fall into neighbouring colour bins, so their share of the edge is added up.
    const share=(c:number[])=>ranked.reduce((n,b)=>n+(apart(shade(b),c)<=48**2?b.n:0),0);
    const model=ranked.slice(0,6).map(shade).filter((c,i)=>!i||apart(c,main)<=near||share(c)>=edge*.35);
    const queue=new Int32Array(w*h);let head=0,tail=0;const limit=(+v.sensitivity)**2;
    function tryPixel(i:number){if(mask[i])return; mask[i]=1;const p=i*4;if(src[p+3]===0||model.some(([r,g,b])=>(src[p]-r)**2+(src[p+1]-g)**2+(src[p+2]-b)**2<=limit)){mask[i]=2;queue[tail++]=i;}}
    for(let x=0;x<w;x++){tryPixel(x);tryPixel((h-1)*w+x);}for(let y=0;y<h;y++){tryPixel(y*w);tryPixel(y*w+w-1);}
    while(head<tail){const i=queue[head++];if(i%w)tryPixel(i-1);if(i%w<w-1)tryPixel(i+1);if(i>=w)tryPixel(i-w);if(i+w<w*h)tryPixel(i+w);}
    for(let i=0;i<mask.length;i++)mask[i]=mask[i]===2?0:255;
    }
    for(const [value,opacity] of [[v.keep,255],[v.erase,0]] as const)for(const rect of regions(value)){const a=box(rect,w,h);for(let y=a.y;y<a.y+a.h;y++)mask.fill(opacity,y*w+a.x,y*w+a.x+a.w);}
    let n=0;for(let i=0;i<mask.length;i++){px.data[i*4+3]*=mask[i]/255;if(mask[i]<255)n++;}
    ctx.putImageData(px,0,0);detail=v.method+' · '+n+' pixels with reduced opacity.';suffix='foreground';
  }else if(rank===133){
    const cols=+v.columns,rows=+v.rows;if(cols>w||rows>h)throw new Error('Each tile must contain at least one pixel.');
    const entries:Record<string,Uint8Array>={};
    for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){signal.throwIfAborted();const l=Math.floor(x*w/cols),t=Math.floor(y*h/rows),tw=Math.floor((x+1)*w/cols)-l,th=Math.floor((y+1)*h/rows)-t;
      const tile=makeCanvas(tw,th);tile.getContext('2d')!.drawImage(bitmap,l,t,tw,th,0,0,tw,th);
      entries['r'+String(y+1).padStart(2,'0')+'-c'+String(x+1).padStart(2,'0')+'.png']=new Uint8Array(await (await canvasBlob(tile,'image/png')).arrayBuffer());
      tile.width=tile.height=1;}
    return {blob:new Blob([zipSync(entries,{level:0})],{type:'application/zip'}),name:stem+'-tiles.zip',detail:cols*rows+' PNG tiles.'};
  }
  return {blob:await canvasBlob(canvas,rank===87?'image/jpeg':'image/png',.9),name:stem+(rank===87?'.jpg':'-'+suffix+'.png'),detail};
  } finally {
    bitmap.removeAttribute('src');
    canvas.width=canvas.height=1;
  }
}
