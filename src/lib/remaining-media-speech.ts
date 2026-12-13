type Word = {word:string;start:number;end:number};
export type Cue = {start:number;end:number;text:string};
let loading: Promise<void> | undefined;
function loadScript() {
  if (!loading) loading = new Promise<void>((resolve,reject) => {
    const script=document.createElement('script'); script.src='/remaining-media-assets/vosk.js';
    script.onload=()=>resolve(); script.onerror=()=>{loading=undefined;reject(new Error('Could not load the local speech engine.'));}; document.head.append(script);
  });
  return loading;
}
export async function recognize(samples:Float32Array, signal:AbortSignal, progress:(msg:string)=>void) {
  await loadScript(); signal.throwIfAborted();
  const model = new (window as any).Vosk.Model(new URL('/remaining-media-models/vosk-en-us-0.15.tar.gz',location.href).href,-1);
  let pending: ((message:any)=>void) | undefined;
  function receive(message:any) { pending?.(message); }
  function next(send:()=>void=()=>{},wait=90000):Promise<any> {
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>finish(undefined,new Error('The local speech engine timed out. Try a shorter English recording.')),wait);
      const abort=()=>finish(undefined,new Error('Canceled.'));
      function finish(value?:any,error?:Error) {clearTimeout(timer); signal.removeEventListener('abort',abort);pending=undefined; error ? reject(error):resolve(value);}
      pending=msg=>msg.event==='error'||msg.result===false ? finish(undefined,new Error('The local speech model could not process the recording.')):finish(msg);
      signal.addEventListener('abort',abort,{once:true}); if(signal.aborted) abort(); else send();
    });
  }
  try {
    progress('Loading local English speech model…');
    model.on('load',receive);model.on('error',receive);
    if (!model.ready) await next();
    const rec=new model.KaldiRecognizer(16000);rec.setWords(true);
    for(const kind of ['partialresult','result','error']) rec.on(kind,receive);
    const words:Word[]=[];
    function collect(message:any) { if(Array.isArray(message.result?.result)) words.push(...message.result.result); }
    for(let i=0;i<samples.length;i+=64000){
      progress('Transcribing English speech · '+Math.floor(100*i/samples.length)+'%');
      collect(await next(()=>rec.acceptWaveformFloat(samples.slice(i,i+64000),16000)));
    }
    collect(await next(()=>rec.retrieveFinalResult()));
    rec.remove();
    const cues:Cue[]=[];
    for(const w of words){
      const prev=cues.at(-1);
      if(!prev||w.start-prev.end>.5||w.end-prev.start>5||prev.text.length+w.word.length>65) cues.push({start:w.start,end:w.end,text:w.word});
      else { prev.text+=' '+w.word;prev.end=w.end; }
    }
    if(!cues.length)throw new Error('No English speech was recognized. Try a clearer recording.');
    return cues;
  } finally {model.terminate();}
}
export function stamp(s:number,sep='.') {
  const ms=Math.round(s*1000),pad=(n:number,size=2)=>String(n).padStart(size,'0');
  return pad(Math.floor(ms/3600000))+':'+pad(Math.floor(ms/60000)%60)+':'+pad(Math.floor(ms/1000)%60)+sep+pad(ms%1000,3);
}
export function captions(cues:Cue[],format:string) {
  return (format==='WebVTT'?'WEBVTT\n\n':'')+cues.map((c,i)=>(format==='WebVTT'?'':(i+1)+'\n')+stamp(c.start,format==='SRT'?',':'.')+' --> '+stamp(c.end,format==='SRT'?',':'.')+'\n'+c.text).join('\n\n')+'\n';
}
export function validateCaptions(text:string) {
  const blocks=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').trim().replace(/^WEBVTT[^\n]*\n+/,'').split(/\n\s*\n/);
  if(!text.trim()||blocks.length>3000)throw new Error('Use 1–3,000 caption cues.');
  let previous=-1;
  return blocks.map((block,i)=>{
    const lines=block.split('\n');if(/^\d+$/.test(lines[0]))lines.shift();
    const match=/^(\d{2}):([0-5]\d):([0-5]\d)[.,](\d{3})\s+-->\s+(\d{2}):([0-5]\d):([0-5]\d)[.,](\d{3})$/.exec(lines.shift()?.trim()||'');
    if(!match)throw new Error('Check the timestamp line in cue '+(i+1)+'.');
    const seconds=(j:number)=>+match[j]*3600+ +match[j+1]*60+ +match[j+2]+ +match[j+3]/1000;
    const start=seconds(1),end=seconds(5),value=lines.join('\n').trim();
    if(start<previous||end<=start||!value)throw new Error('Check the start, end and text in cue '+(i+1)+'.');
    previous=start; return {start,end,text:value};
  });
}
