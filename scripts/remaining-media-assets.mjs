import {cp,mkdir,access,readFile,writeFile,realpath} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
const out = resolve('public/remaining-media-assets');
await mkdir(out,{recursive:true});
for (const [src,name] of [
 ['@ffmpeg/core/dist/esm/ffmpeg-core.js','ffmpeg-core.js'],['@ffmpeg/core/dist/esm/ffmpeg-core.wasm','ffmpeg-core.wasm'],
 ['@ffmpeg/ffmpeg/dist/esm','ffmpeg'],['libraw-wasm/dist','libraw'],
 ['pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf','LiberationSans-Regular.ttf'],['pdfjs-dist/standard_fonts/LICENSE_LIBERATION','LICENSE_LIBERATION'],
 ['qrcode/license','QR-Code-LICENSE.txt'],['jsqr/LICENSE','jsQR-LICENSE.txt'],['fflate/LICENSE','fflate-LICENSE.txt'],
 ['pdfjs-dist/LICENSE','APACHE-2.0.txt']]) await cp(resolve('node_modules',src),resolve(out,name),{recursive:true});
await cp('src/lib/remaining-media-notices.txt',resolve(out,'NOTICES.txt'));
// The published Vosk worker assumes that persistent IndexedDB is available.
// A private utility only needs a per-job memory filesystem, including in private windows.
const vosk=await readFile(resolve('node_modules/vosk-browser/dist/vosk.js'),'utf8');
const factory="var WorkerFactory = createBase64WorkerFactory('";
const start=vosk.indexOf(factory), end=vosk.indexOf("', null, false);",start+factory.length);
if(start<0||end<0)throw new Error('Unknown Vosk worker build');
let worker=Buffer.from(vosk.slice(start+factory.length,end),'base64').toString('utf8');
for(const [source,replacement] of [
 ['this.Vosk.FS.mount(this.Vosk.IDBFS, {}, storagePath);',''],
 ['return this.Vosk.syncFilesystem(true);','return Promise.resolve();'],
 ['return this.Vosk.syncFilesystem(false);','return Promise.resolve();'],
 ['this.model.delete();','if (this.model) this.model.delete();']
]){
 if(!worker.includes(source))throw new Error('Unknown Vosk memory filesystem implementation');
 worker=worker.replace(source,replacement);
}
const localFactory="var workerUrl = new URL('vosk.worker.js', document.currentScript.src).href; function WorkerFactory() { return new Worker(workerUrl); }";
await writeFile(resolve(out,'vosk.js'),vosk.slice(0,start)+localFactory+vosk.slice(end+"', null, false);".length));
await writeFile(resolve(out,'vosk.worker.js'),worker);
const ortRequire=createRequire(await realpath(resolve('node_modules/@huggingface/transformers/package.json')));
const ortDist=dirname(ortRequire.resolve('onnxruntime-web'));
for(const file of ['ort.wasm.min.mjs','ort-wasm-simd-threaded.mjs','ort-wasm-simd-threaded.wasm'])await cp(resolve(ortDist,file),resolve(out,file));
const maskModel=await readFile('public/remaining-media-models/u2netp.onnx').catch(()=>{throw new Error('Restore the local object model with python scripts/remaining-media-model.py.');});
if(createHash('sha256').update(maskModel).digest('hex')!=='309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8')throw new Error('Invalid U2-NetP model checksum');
try { await access('public/remaining-media-models/vosk-en-us-0.15.tar.gz'); }
catch { throw new Error('Restore the verified offline English speech model with python scripts/remaining-media-model.py before building.'); }
