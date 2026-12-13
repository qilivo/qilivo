import {nameStem,makeCanvas,canvasBlob,localImage,byteSize} from './media-common';
import {regions,type Values,type Result} from './remaining-media-regions';
import {captions,recognize,validateCaptions,stamp} from './remaining-media-speech';
import {zipSync} from 'fflate';

export async function codecOp(rank:number,files:File[],v:Values,signal:AbortSignal,progress:(s:string)=>void):Promise<Result>{
  const file=files[0],stem=nameStem(file);
  if(rank===130){const {stripMp3}=await import('./remaining-media-metadata');const r=stripMp3(new Uint8Array(await file.arrayBuffer()),v.mode);return {...r,name:stem+'-clean.mp3'};}
  const {FFmpeg}=await import('@ffmpeg/ffmpeg'),ff=new FFmpeg(),base=new URL('/remaining-media-assets/',location.href);
  const stop=()=>ff.terminate();signal.addEventListener('abort',stop,{once:true});
  let logs:string[]=[];
  ff.on('log',({message})=>{logs.push(message);if(logs.length>100)logs.shift();});
  ff.on('progress',({progress:f})=>{if(f>=0&&f<=1)progress('Processing locally · '+Math.round(f*100)+'%');});
  // One processor core encodes video in this page. Five minutes of high-resolution video
  // can take many minutes on a phone, so the limit only stops a run that will not finish.
  const timeLimit=30*60*1000;
  async function exec(args:string[]){
    logs=[];const started=performance.now();
    const code=await ff.exec(['-hide_banner','-protocol_whitelist','file,pipe','-threads','1',...args],timeLimit);
    if(code!==0){
      if(performance.now()-started>=timeLimit-1000)throw new Error('Processing took longer than 30 minutes on this device. Try a shorter clip or a smaller frame size.');
      const error=logs.filter(s=>/invalid|not found|error|unsupported|not contain/i.test(s)).slice(-2).join(' ').slice(0,300);
      throw new Error('Could not process this media.'+(error?' '+error:' Check the file and selected settings.'));}
  }
  const read=async(path:string)=>{
    const data=await ff.readFile(path);
    if(!(data instanceof Uint8Array))throw new Error('No output was produced. Check the chosen interval.');
    // Blob accepts ArrayBuffer-backed views only. Keep the exact byte range
    // of a transferred FFmpeg buffer without duplicating large video files.
    return data.buffer instanceof ArrayBuffer
      ? new Uint8Array(data.buffer,data.byteOffset,data.byteLength)
      : new Uint8Array(data);
  };
  async function probe(path:string){
    const report=path+'.probe.json';
    // Core 0.12.10 can return -1 after writing a successful ffprobe report.
    // Read a unique report for this input and require a valid container and streams.
    await ff.ffprobe(['-v','error','-protocol_whitelist','file,pipe','-show_format','-show_streams','-of','json','-o',report,path],30000);
    try{const metadata=JSON.parse(new TextDecoder().decode(await read(report)));
      if(metadata.format&&metadata.streams?.length)return metadata;
    }catch{/* Unsupported or corrupt container. */}
    throw new Error('Unrecognized or unsupported media.');
  }
  try{
    progress('Loading the local media codec…');
    await ff.load({coreURL:new URL('ffmpeg-core.js',base).href,wasmURL:new URL('ffmpeg-core.wasm',base).href,classWorkerURL:new URL('ffmpeg/worker.js',base).href});
    signal.throwIfAborted();
    const palette=(f:string)=>f+',split[p][s];[p]palettegen=max_colors='+v.palette+':stats_mode=diff[pal];[s][pal]paletteuse=dither=bayer';
    if(rank===141){
      let h=0;
      for(const [i,img] of files.entries()){signal.throwIfAborted();const image=await localImage(img),w=+v.width;
        if(!i)h=Math.max(1,Math.round(w*image.naturalHeight/image.naturalWidth));
        const canvas=makeCanvas(w,h),ctx=canvas.getContext('2d')!,ratio=Math.min(w/image.naturalWidth,h/image.naturalHeight);
        ctx.drawImage(image,(w-image.naturalWidth*ratio)/2,(h-image.naturalHeight*ratio)/2,image.naturalWidth*ratio,image.naturalHeight*ratio);
        await ff.writeFile('frame'+String(i).padStart(3,'0')+'.png',new Uint8Array(await (await canvasBlob(canvas,'image/png')).arrayBuffer()));}
      await exec(['-framerate','100/'+Math.round(+v.duration*100),'-i','frame%03d.png','-filter_complex',palette('[0:v]format=rgba'),'-loop',String(v.repeat),'-final_delay',String(Math.round(+v.duration*100)),'out.gif']);
      return {blob:new Blob([await read('out.gif')],{type:'image/gif'}),name:'animation.gif',detail:files.length+' frames.'};
    }
    const ext=(file.name.match(/\.([a-z0-9]{1,6})$/i)?.[1]||'dat').toLowerCase(),input='input.'+ext;
    await ff.writeFile(input,new Uint8Array(await file.arrayBuffer()));const info=await probe(input);
    const video=info.streams.find((s:any)=>s.codec_type==='video'&&!s.disposition?.attached_pic),audio=info.streams.find((s:any)=>s.codec_type==='audio');
    const duration=Number(info.format.duration??video?.duration??audio?.duration);
    if(!Number.isFinite(duration)||duration<=0||duration>300)throw new Error('Choose a recording or animation with a known duration of up to five minutes.');
    if(video&&(video.width*video.height>16_000_000||video.width>8192||video.height>8192))throw new Error('Choose video up to 16 megapixels per frame.');
    const inputArgs=['-i',input],encode=['-c:v','libx264','-preset','ultrafast','-pix_fmt','yuv420p','-threads','1','-c:a','aac','-movflags','+faststart'];
    let out='out.mp4',type='video/mp4',detail='',suffix='converted';
    if([63,92,95,96,97,138,142,149,175].includes(rank)&&!audio)throw new Error('No audio stream found.');
    if([81,84,100,101,112,113,137,139,185].includes(rank)&&!video)throw new Error('No video or animation stream found.');
    if(rank===63&&!(info.format.format_name||'').split(',').includes('mp4'))throw new Error('Choose an MP4 video with audio.');
    if(rank===92&&info.format.format_name!=='wav')throw new Error('Choose an uncompressed WAV recording.');
    if(rank===185&&video.codec_name!=='gif')throw new Error('Choose a GIF animation.');
    const audioMap=audio?['-map','0:'+audio.index]:[],videoMap=video?['-map','0:'+video.index]:[];
    const boundedRange=()=>{
      const start=+v.start,end=+v.end;
      if(start<0||end<=start||end>duration+.01)throw new Error('Choose an interval inside 0–'+duration.toFixed(2)+' seconds.');
      return ['-ss',String(start),'-t',String(end-start)];
    };
    if([63,92,96].includes(rank)){
      out='out.mp3';type='audio/mpeg';
      await exec([...inputArgs,...audioMap,'-vn','-c:a','libmp3lame','-b:a',v.bitrate+'k',out]);
      detail=v.bitrate+' kbps.';
    }else if(rank===81){
      out='out.mkv';type='video/x-matroska';suffix='without-tags';
      await exec([...inputArgs,...videoMap,...audioMap,'-map_metadata','-1','-map_metadata:s','-1','-map_chapters','-1','-c','copy',out]);
      const checked=await probe(out);const keys=(tags:Record<string,string>={})=>Object.keys(tags).filter(k=>!['encoder','duration','language'].includes(k.toLowerCase()));
      if(keys(checked.format.tags).length||checked.streams.some((s:any)=>keys(s.tags).length))throw new Error('Custom tags remained after rewriting the container.');
      if(checked.streams.length!==videoMap.length/2+audioMap.length/2||checked.streams[0].codec_name!==video.codec_name||audio&&checked.streams[1].codec_name!==audio.codec_name)throw new Error('The exported streams could not be verified.');
      detail='Reopened the Matroska copy and verified '+checked.streams.length+' stream(s) and no custom tags.';
    }else if(rank===84){
      boundedRange();const boxes=regions(v.regions);if(!boxes.length)throw new Error('Select a face region.');
      // FFmpeg autorotates phone footage before applying the filters. Work in
      // displayed coordinates and round masks OUT to the chroma grid so that
      // neither the right nor the bottom edge exposes a strip of the source.
      const rotation=Number(video.side_data_list?.find((side:any)=>side.rotation!=null)?.rotation??video.tags?.rotate??0);
      const portrait=Math.abs(rotation)%180===90;
      const width=portrait?video.height:video.width,height=portrait?video.width:video.height;
      let chain='[0:'+video.index+']pad=ceil(iw/2)*2:ceil(ih/2)*2[padded];',prev='padded';
      for(const [i,r] of boxes.entries()){
        const x=2*Math.floor(width*r.x/200),y=2*Math.floor(height*r.y/200);
        const w=2*Math.ceil(width*(r.x+r.w)/200)-x,h=2*Math.ceil(height*(r.y+r.h)/200)-y;
        // Scale with the selected area. Blur alone cannot guarantee anonymity.
        const radius=Math.max(2,Math.min(1000,Math.max(w,h)/6));
        chain+='['+prev+']split[back'+i+'][cut'+i+'];[cut'+i+']crop='+w+':'+h+':'+x+':'+y+',gblur=sigma='+radius+'[blur'+i+'];[back'+i+'][blur'+i+']overlay='+x+':'+y+":enable='between(t,"+v.start+','+v.end+")'[out"+i+'];';prev='out'+i;
      }
      await exec([...inputArgs,'-filter_complex',chain+'['+prev+']pad=ceil(iw/2)*2:ceil(ih/2)*2[v]','-map','[v]',...audioMap,...encode,out]);suffix='blurred';
    }else if(rank===95||rank===175||rank===138){
      out='out.wav';type='audio/wav';let filter:string[]=[];
      if(rank===95){filter=boundedRange();suffix='trimmed';}
      if(rank===175){
        const intervals=v.intervals.trim().split(/\r?\n/).map((line:string)=>{
          const values=line.split(',').map(p=>p.trim());const [a,b]=values.map(Number);
          if(values.length!==2||values.some(s=>!s)||!Number.isFinite(a)||!Number.isFinite(b)||a<0||b<=a||b>duration+.01)throw new Error('Enter valid start/end values inside the recording.');
          return 'between(t,'+a+','+b+')';});
        if(intervals.length>100)throw new Error('Use up to 100 intervals.');
        // Evaluate for every sample instead of muting entire codec blocks at the boundary.
        const channels=audio.channels;if(channels>2)throw new Error('Choose a mono or stereo recording.');
        const expressions=Array.from({length:channels},(_,i)=>"if("+intervals.join('+')+",0,val("+i+"))").join('|');
        filter=['-af',"aeval='"+expressions+"'"];suffix='muted';
      }
      if(rank===138){
        // Read float PCM to measure even very quiet peaks without integer rounding.
        await exec([...inputArgs,...audioMap,'-vn','-f','f32le','measure.bin']);
        const bytes=await read('measure.bin');const values=new Float32Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/4);let peak=0;
        for(const n of values)peak=Math.max(peak,Math.abs(n));
        const gain=peak?10**(+v.peak/20)/peak:1;filter=['-af','volume='+gain.toPrecision(12)+':precision=double'];suffix='normalized';
        detail=peak?'Target peak '+v.peak+' dBFS.':'The source is silent.';
      }
      await exec([...inputArgs,...audioMap,...filter,'-c:a','pcm_s16le',out]);
    }else if(rank===97){
      out='out.png';type='image/png';suffix='waveform';
      // Without a ceiling, mixing channels into float samples adds them up: stereo would be drawn 1.41 times too tall.
      await exec([...inputArgs,...audioMap,'-vn','-ac','1','-ar','16000','-rematrix_maxval','1.0','-f','f32le','wave.bin']);
      const bytes=await read('wave.bin'),samples=new Float32Array(bytes.buffer,bytes.byteOffset,bytes.length/4),w=+v.width,h=+v.height,canvas=makeCanvas(w,h),ctx=canvas.getContext('2d')!;
      ctx.fillStyle=v.background;ctx.fillRect(0,0,w,h);ctx.fillStyle=v.color;
      for(let x=0;x<w;x++){let lo=0,hi=0;for(let i=Math.floor(x*samples.length/w);i<Math.min(samples.length,Math.ceil((x+1)*samples.length/w));i++){lo=Math.min(lo,samples[i]);hi=Math.max(hi,samples[i]);}
        const top=h/2*(1-Math.min(1,hi*+v.gain)),bottom=h/2*(1-Math.max(-1,lo*+v.gain));ctx.fillRect(x,top,1,Math.max(1,bottom-top));}
      return {blob:await canvasBlob(canvas,'image/png'),name:stem+'-waveform.png',detail:duration.toFixed(2)+' seconds.'};
    }else if(rank===100){
      const frames:Record<string,Uint8Array<ArrayBuffer>>={};
      for(let i=0;i<+v.count;i++){const at=+v.start+i*+v.interval;if(at>=duration)throw new Error('The selected frame sequence extends past '+duration.toFixed(2)+' seconds.');
        const fname='frame-'+String(i+1).padStart(3,'0')+'-'+at.toFixed(3)+'s.png';
        await exec(['-ss',String(at),...inputArgs,...videoMap,'-frames:v','1','-threads','1',fname]);frames[fname]=await read(fname);}
      const entries=Object.entries(frames);return entries.length===1?{blob:new Blob([entries[0][1]],{type:'image/png'}),name:entries[0][0]}:{blob:new Blob([zipSync(frames,{level:0})],{type:'application/zip'}),name:stem+'-frames.zip',detail:entries.length+' PNG frames.'};
    }else if(rank===101){
      const cues=validateCaptions(v.srt);if(cues.some(c=>c.end>duration+.01))throw new Error('A caption extends beyond the end of the video.');
      await ff.writeFile('captions.srt',captions(cues,'SRT'));
      const font=await fetch('/remaining-media-assets/LiberationSans-Regular.ttf',{signal});if(!font.ok)throw new Error('The bundled caption font could not be loaded.');
      await ff.createDir('fonts');await ff.writeFile('fonts/LiberationSans-Regular.ttf',new Uint8Array(await font.arrayBuffer()));
      await exec([...inputArgs,...videoMap,...audioMap,'-vf',"subtitles=captions.srt:fontsdir=fonts:force_style='FontName=Liberation Sans,FontSize=22',pad=ceil(iw/2)*2:ceil(ih/2)*2",...encode,out]);suffix='captioned';
    }else if(rank===112||rank===137||rank===139){
      let copied=false;if(rank===139&&v.mode==='Prefer lossless remux'&&['h264','hevc','av1','mpeg4'].includes(video.codec_name)&&(!audio||['aac','mp3','alac'].includes(audio.codec_name))){
        await exec([...inputArgs,...videoMap,...audioMap,'-c','copy','-movflags','+faststart',out]);copied=true;
      }
      const webm=rank===137&&v.encoder==='VP8 · WebM';
      if(webm){out='out.webm';type='video/webm';}
      if(!copied){const filter=rank===137?'scale='+Math.max(16,Math.floor(Math.min(video.width,+v.width)/2)*2)+':-2':'pad=ceil(iw/2)*2:ceil(ih/2)*2';
        const codecs=webm?['-c:v','libvpx','-deadline','realtime','-cpu-used','5','-threads','1','-pix_fmt','yuv420p','-c:a','libopus']:encode;
        await exec([...inputArgs,...videoMap,...audioMap,...(rank===112?boundedRange():[]),'-vf',filter,...codecs,...(rank===137?['-b:v',v.videoRate+'k','-maxrate',v.videoRate+'k','-bufsize',(+v.videoRate*2)+'k']:[]),out]);}
      detail=copied?'Remuxed without video recompression.':webm?'Encoded as VP8 video with Opus when audio is present.':'Encoded as H.264 video with AAC when audio is present.';suffix=rank===112?'trimmed':rank===137?'compressed':'converted';
    }else if(rank===113||rank===185){
      out='out.gif';type='image/gif';suffix='animation';
      if(rank===113)boundedRange();
      const seconds=rank===113?+v.end- +v.start:duration;
      if(seconds>30||seconds*(+v.fps)>450)throw new Error('Use up to 30 seconds and 450 output frames.');
      const args=rank===113?['-ss',v.start,'-t',String(seconds),...inputArgs]:inputArgs;
      await exec([...args,'-filter_complex',palette('[0:v]fps='+v.fps+',scale='+Math.min(+v.width,video.width)+':-1:flags=lanczos'),'-loop','0',out]);
    }else if(rank===142||rank===149){
      await exec([...inputArgs,...audioMap,'-vn','-ac','1','-ar','16000','-rematrix_maxval','1.0','-f','f32le','speech.bin']);
      const bytes=await read('speech.bin'),cues=await recognize(new Float32Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/4),signal,progress);
      const format=rank===142?'text':v.format;
      const value=rank===142?cues.map(c=>'['+stamp(c.start)+' – '+stamp(c.end)+'] '+c.text).join('\n'):captions(cues,format);
      return {blob:new Blob([value],{type:format==='WebVTT'?'text/vtt':'text/plain;charset=utf-8'}),name:stem+(rank===142?'.txt':format==='SRT'?'.srt':'.vtt'),editable:rank===142?'text':'captions',detail:'Review the recognized words and timestamps.'};
    }else throw new Error('Unknown media operation.');
    const blob=new Blob([await read(out)],{type});if(!blob.size)throw new Error('No output was produced. Check the chosen interval.');
    return {blob,name:stem+'-'+suffix+'.'+out.split('.').at(-1),detail:detail+' Original '+byteSize(file.size)+' · copy '+byteSize(blob.size)+'.'};
  }finally{signal.removeEventListener('abort',stop);ff.terminate();}
}
