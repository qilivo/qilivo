import {makeCanvas} from './media-common';

export async function foregroundMask(image:HTMLImageElement,signal:AbortSignal){
  signal.throwIfAborted();
  const down=makeCanvas(320,320),ctx=down.getContext('2d')!;
  ctx.drawImage(image,0,0,320,320);
  const input=ctx.getImageData(0,0,320,320).data;
  const worker=new Worker(new URL('./remaining-media-segment.worker.ts',import.meta.url),{type:'module'});
  let stop:()=>void=()=>{};
  let timer=0;
  try{
    const mask=await new Promise<Uint8ClampedArray>((resolve,reject)=>{
      stop=()=>reject(new Error('Canceled.'));
      signal.addEventListener('abort',stop,{once:true});
      worker.onerror=()=>reject(new Error('The local object model could not start. Choose the uniform background method or use a browser with WebAssembly SIMD.'));
      worker.onmessage=({data})=>data.error?reject(new Error(data.error)):resolve(data.mask);
      timer=window.setTimeout(()=>reject(new Error('Object detection timed out. Try the uniform background method.')),120000);
      worker.postMessage(input,[input.buffer]);
    });
    const small=ctx.createImageData(320,320);
    for(let i=0;i<mask.length;i++)small.data.set([255,255,255,mask[i]],4*i);
    ctx.putImageData(small,0,0);
    const full=makeCanvas(image.naturalWidth,image.naturalHeight),out=full.getContext('2d')!;
    out.drawImage(down,0,0,full.width,full.height);
    return out.getImageData(0,0,full.width,full.height).data;
  }finally{clearTimeout(timer);signal.removeEventListener('abort',stop);worker.terminate();}
}
