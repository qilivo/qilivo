import { mkdir, stat, rename, realpath, copyFile, unlink } from 'node:fs/promises';
import { createReadStream, createWriteStream } from 'node:fs';
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { resolve, join, dirname } from 'node:path';
import { createRequire } from 'node:module';
const root = resolve('public/remaining-text-models');
const manifests = [
  ['Xenova/all-MiniLM-L6-v2','751bff37182d3f1213fa05d7196b954e230abad9',['README.md','config.json','tokenizer.json','tokenizer_config.json','special_tokens_map.json','onnx/model_quantized.onnx']],
  ['Xenova/opus-mt-en-fr','28726206f80896b90035bd99cccd5cc1e151f916',['README.md','config.json','generation_config.json','tokenizer_config.json','tokenizer.json','special_tokens_map.json','onnx/encoder_model_quantized.onnx','onnx/decoder_model_merged_quantized.onnx']]
];
const checksums = {
  'onnx/model_quantized.onnx':'afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1',
  'onnx/encoder_model_quantized.onnx':'0a81bdba62f53223740a8c6c6f58e716eba8ea1f92dfa569caf27ed5e3b6a0f7',
  'onnx/decoder_model_merged_quantized.onnx':'333b244bce16023df04541c8cf9fd60aec9b0569da393c4b831d561897b0bda8'
};
async function checkFile(path,file) {
  if (!(await stat(path)).size) return false;
  if (!checksums[file]) return true;
  const hash=createHash('sha256');
  for await (const block of createReadStream(path)) hash.update(block);
  return hash.digest('hex')===checksums[file];
}
async function getFile(folder, revision, file) {
  const path = join(root,folder,file);
  try { if (await checkFile(path,file)) return; } catch (e) {if(e.code!=='ENOENT') throw e;}
  if (!process.argv.includes('--fetch')) throw new Error('Missing or damaged ' + folder + '/' + file + '. Run node scripts/remaining-text-assets.mjs --fetch first.');
  await mkdir(dirname(path),{recursive:true});
  const url = 'https://huggingface.co/' + folder + '/resolve/' + revision + '/' + file + '?download=true';
  const res = await fetch(url);
  if (!res.ok) throw new Error('Model download failed (' + res.status + '): ' + folder + '/' + file);
  const part = path + '.' + process.pid + '.part';
  try {
    await pipeline(Readable.fromWeb(res.body),createWriteStream(part));
    const expected = res.headers.get('content-length');
    if ((expected && (await stat(part)).size !== Number(expected)) || !await checkFile(part,file)) throw new Error('Incomplete or damaged asset ' + file);
    await rename(part,path);
  } finally {
    await unlink(part).catch(e=>{if (e.code!=='ENOENT') throw e;});
  }
}
for (const [folder,revision,files] of manifests) {
  await Promise.all(files.map(file => getFile(folder,revision,file)));
  console.log('Prepared',folder,revision);
}
if (!process.argv.includes('--models-only')) {
  const runtime=join(root,'runtime');
  await mkdir(runtime,{recursive:true});
  const dist=resolve('node_modules/@huggingface/transformers/dist');
  await copyFile(join(dist,'transformers.min.js'),join(runtime,'transformers.mjs'));
  const require=createRequire(await realpath(resolve('node_modules/@huggingface/transformers/package.json')));
  const ortRoot=dirname(dirname(require.resolve('onnxruntime-web')));
  const ortDist=join(ortRoot,'dist');
  for (const file of ['ort-wasm-simd-threaded.asyncify.mjs','ort-wasm-simd-threaded.asyncify.wasm']) await copyFile(join(ortDist,file),join(runtime,file));
  await copyFile('src/lib/remaining-text-models-notices.txt',join(root,'NOTICES.txt'));
  await copyFile(resolve('node_modules/@huggingface/transformers/LICENSE'),join(runtime,'Transformers-LICENSE'));
}
