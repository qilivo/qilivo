import {mkdir,readFile,writeFile,copyFile} from 'node:fs/promises';
import {join} from 'node:path';
import {locales} from '../src/data/locales.mjs';
const fonts = {hi:'noto-sans-devanagari',ja:'noto-sans-jp',ko:'noto-sans-kr'};
for(const [lang,family] of Object.entries(fonts)){
  const from=join('node_modules/@fontsource-variable',family),to=join('dist/fonts/lang',lang);
  await mkdir(join(to,'files'),{recursive:true});
  const css=await readFile(join(from,'wght.css'),'utf8');
  for(const match of css.matchAll(/url\(\.\/files\/([^()]+)\)/g))
    await copyFile(join(from,'files',match[1]),join(to,'files',match[1]));
  const interfaceSubset = await readFile(join('public/fonts/ui',lang+'.css'),'utf8');
  await writeFile(join(to,'font.css'),css+'\n'+interfaceSubset);
  await copyFile(join(from,'LICENSE'),join(to,'LICENSE.txt'));
}
await copyFile('node_modules/@fontsource/instrument-serif/LICENSE','dist/fonts/instrument-serif-license.txt');
const keys=JSON.parse(await readFile('src/i18n/runtime-keys.json','utf8'));
await mkdir('dist/i18n',{recursive:true});
for(const {slug} of locales.filter(l=>l.slug!=='en')){
  const dict=JSON.parse(await readFile('src/i18n/messages/'+slug+'.json','utf8'));
  const pairs={};
  for(const key of keys){
    if(typeof dict[key]!=='string' || !dict[key].trim())throw Error('Missing runtime translation for '+slug+' / '+key);
    const slots=s=>[...s.matchAll(/\{\d+\}/g)].map(m=>m[0]).sort().join();
    if(slots(key)!==slots(dict[key]))throw Error('Interpolation mismatch for '+slug+' / '+key);
    if(dict[key]!==key)pairs[key]=dict[key];
  }
  await writeFile('dist/i18n/'+slug+'.js','globalThis.QilivoMessages=Object.freeze('+JSON.stringify(pairs)+');\n');
}

