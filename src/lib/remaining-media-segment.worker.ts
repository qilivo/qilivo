// U²-NetP expects a 320 × 320 RGB tensor normalized with ImageNet channel statistics.
self.onmessage=async({data:rgba}:{data:Uint8ClampedArray})=>{
  let session;
  try{
    const base=new URL('/remaining-media-assets/',self.location.href);
    const moduleUrl=new URL('ort.wasm.min.mjs',base).href;
    const ort=await import(/* @vite-ignore */ moduleUrl);
    ort.env.wasm.numThreads=1;
    ort.env.wasm.wasmPaths=base.href;
    const side=320,plane=side*side,values=new Float32Array(plane*3);
    const mean=[.485,.456,.406],std=[.229,.224,.225];
    let peak=1;
    for(let i=0;i<rgba.length;i+=4)peak=Math.max(peak,rgba[i],rgba[i+1],rgba[i+2]);
    for(let i=0;i<plane;i++)for(let c=0;c<3;c++)values[c*plane+i]=(rgba[i*4+c]/peak-mean[c])/std[c];
    session=await ort.InferenceSession.create(new URL('/remaining-media-models/u2netp.onnx',self.location.href).href,{executionProviders:['wasm']});
    const tensor=new ort.Tensor('float32',values,[1,3,side,side]);
    const outputs=await session.run({[session.inputNames[0]]:tensor},[session.outputNames[0]]);
    const scores=outputs[session.outputNames[0]].data as Float32Array;
    let low=Infinity,high=-Infinity;
    for(const f of scores){low=Math.min(low,f);high=Math.max(high,f);}
    if(high-low<.000001)throw new Error('No distinct subject found. Try the uniform background mode.');
    const mask=Uint8ClampedArray.from(scores,n=>255*(n-low)/(high-low));
    self.postMessage({mask},{transfer:[mask.buffer]});
  }catch(e){self.postMessage({error:e instanceof Error?e.message:'The local object model could not process the image.'});}
  finally{await session?.release();}
};
