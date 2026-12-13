export type Field = { key: string; label: string; value: string; type?: 'number' | 'textarea' | 'color' | 'text'; choices?: string[]; min?: number; max?: number; step?: number };
const number = (key:string,label:string,value:number,min:number,max:number,step=1):Field => ({key,label,value:String(value),type:'number',min,max,step});
const choice = (key:string,label:string,choices:string[]):Field => ({key,label,choices,value:choices[0]});
const area = (key:string,label:string,value:string):Field => ({key,label,type:'textarea',value});
const color = (key:string,label:string,value:string):Field => ({key,label,type:'color',value});
const bitrate = choice('bitrate','Audio bitrate (kbps)',['128','64','96','192','256','320']);
const range = [number('start','Start (seconds)',0,0,300,.01),number('end','End (seconds)',1,0.01,300,.01)];
const rects = area('regions','Regions in % (x, y, width, height — one per line)','25,25,50,50');
const bg = color('background','Background color','#ffffff');
const dims = number('width','Output width (px)',480,16,1920);
const fps = number('fps','Frames per second',10,1,30);
const palette = number('palette','Palette colors',128,4,256);
const video = 'video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov,.mkv';
const raster = 'image/png,image/jpeg,image/webp';
const audio = 'audio/*,.wav,.mp3,.flac,.m4a,.ogg';
const formats: Record<number,string> = {63:video,65:'.dng,.cr2,.nef,.arw,.cr3,.raf,.orf,.rw2',66:raster,67:raster,72:raster,76:raster,81:video,82:raster,84:video,87:'image/webp',88:'',92:'.wav,audio/wav',95:audio,96:audio,97:audio,100:video,101:video,107:raster,112:video,113:video,124:raster,129:raster,130:'.mp3,audio/mpeg',133:raster,134:'image/jpeg',137:video,138:audio,139:video,141:raster,142:audio,149:audio,175:audio,185:'image/gif'};
export const options:Record<number,Field[]> = {
63:[bitrate],65:[number('ev','Exposure compensation (EV)',0,-2,2,.1),choice('orientation','Orientation',['Camera orientation','Rotate 90° clockwise','Rotate 180°','Rotate 90° counterclockwise']),choice('size','Output size',['Half size (faster)','Full size'])],
66:[rects,choice('mask','Mask',['Opaque','Blur']),color('color','Mask color','#191919')],67:[number('columns','Columns',3,1,10),number('cell','Thumbnail width (px)',240,64,1024),bg],
72:[number('x','Left (px)',0,0,16383),number('y','Top (px)',0,0,16383),number('width','Crop width (px)',32,1,16384),number('height','Crop height (px)',32,1,16384),choice('aspect','Aspect ratio',['Custom','1:1','4:3','16:9','3:2'])],
76:[choice('simulation','Simulation',['Deuteranopia','Protanopia','Tritanopia','Achromatopsia'])],81:[],82:[],84:[...range,rects],87:[bg],88:[area('text','Text to encode','https://example.com'),choice('ecc','Error correction',['M','L','Q','H']),number('margin','Quiet zone (modules)',4,4,16)],
92:[bitrate],95:range,96:[bitrate],97:[number('width','Waveform width (px)',800,64,4096),number('height','Waveform height (px)',200,32,2048),color('color','Waveform color','#28513d'),bg,number('gain','Display gain',1,.1,10,.1)],
100:[number('start','First frame (seconds)',0,0,300,.01),number('count','Number of frames',1,1,20),number('interval','Interval (seconds)',.25,.01,60,.01)],
101:[area('srt','Reviewed SRT captions','1\n00:00:00,000 --> 00:00:01,000\nSample caption')],
107:[rects,color('color','Opaque mask color','#000000')],112:range,113:[...range,dims,fps,palette],124:[number('threshold','Channel difference threshold (0–255)',10,0,255)],
129:[choice('method','Segmentation method',['Object detection (U²-NetP)','Uniform background']),number('sensitivity','Uniform background tolerance',38,1,175),area('keep','Keep regions in % (x, y, width, height)',''),area('erase','Erase regions in % (x, y, width, height)','')],
130:[choice('mode','Tags to remove',['All ID3 tags, comments and artwork','Only embedded artwork','Only comments'])],
133:[number('columns','Columns',2,1,20),number('rows','Rows',2,1,20)],
134:[],137:[choice('encoder','Video codec and container',['H.264 · MP4','VP8 · WebM']),dims,number('videoRate','Video bitrate (kbps)',500,64,8000)],138:[number('peak','Target peak (dBFS)',-1,-24,0,.1)],
139:[choice('mode','Conversion mode',['Prefer lossless remux','Encode H.264 + AAC'])],
141:[number('duration','Each frame (seconds)',.5,.05,5,.01),number('repeat','Loop count (0 = forever)',0,0,100),dims,palette],
142:[],149:[choice('format','Caption format',['SRT','WebVTT'])],175:[area('intervals','Intervals in seconds (start, end — one per line)','0,0.25')],
185:[dims,fps,palette]};
export const hints:Record<number,string> = {
65:'LibRaw develops supported DNG, CR2, NEF and other camera formats in sRGB. The format must be supported by the included decoder.',
66:'Choose the face regions before export. Opaque coverage offers stronger concealment than blur.',
67:'Choose up to 16 photos. Adjust their order before creating the sheet.',
72:'The crop must fit within the original image. An aspect ratio sets the height from your chosen width.',
76:'An approximate full-severity sRGB simulation using the Machado matrices, or luminance for achromatopsia.',
81:'Copies the primary video and optional audio into Matroska, removing custom container and stream tags. Technical codec fields remain.',
82:'Decoded text is displayed as plain text. Links stay closed.',
84:'Set a fixed rectangular mask for each face and a time interval. Preview the start and end frames to check coverage of moving subjects.',
101:'SRT text is rendered into the image and remains visible in the exported MP4.',
107:'Opaque rectangles are flattened into a new PNG. Inspect the entire image before sharing.',
124:'Choose the original and comparison images. Dimensions must match. Changed pixels appear in magenta.',
129:'The U²-NetP model identifies the main subject on your device. The first run loads about 19 MB. For flat backdrops, choose Uniform background. Refine the result with keep or erase regions.',
130:'Supports ID3v1 and ordinary ID3v2.3/v2.4 tags. The audio frames stay intact. APE tags and unsupported ID3 layouts are reported.',
133:'Tiles cover every original pixel; the outer cells can differ by one pixel. The export is a ZIP of numbered PNGs.',
134:'Removes standard EXIF GPS directories and the GPS properties repeated in XMP without recompressing JPEG pixels. Other location information may remain in IPTC, maker notes or the image itself.',
139:'Remux preserves compatible streams. Encoding creates H.264 video and AAC audio.',
141:'Choose at least two images and arrange them in playback order.',
142:'English speech, up to five minutes. Loads the bundled US English speech model (about 40 MB) on your device. Check the recognized text before exporting.',
149:'English speech, up to five minutes. Loads the bundled US English speech model (about 40 MB). Review and edit the times and text before saving.',
175:'The selected intervals become silence. The WAV copy retains the recording’s timing.',
185:'The output uses a global optimized palette. Inspect the preview and size before saving.'};
export const multi = new Set([67,124,141]);
export const audioVideo = new Set([63,81,84,92,95,96,97,100,101,112,113,130,137,138,139,141,142,149,175,185]);
export const formatFor=(rank:number)=>formats[rank];
