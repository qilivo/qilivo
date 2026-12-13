import {readFile, readdir, mkdir, writeFile} from 'node:fs/promises';
import {dirname, join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createCanvas, GlobalFonts, loadImage} from '@napi-rs/canvas';
import {tools, toolUrl} from '../src/data/tools.ts';
import {hubs, hubFor} from '../src/data/navigation.ts';
import {locales, localizedPath, sitePages} from '../src/data/locales.mjs';

const width=1200, height=630, padding=76;
const family='Qilivo Sans';
if (!GlobalFonts.register(await readFile('node_modules/@fontsource-variable/dm-sans/files/dm-sans-latin-wght-normal.woff2'),family))
  throw Error('The share-card font could not be loaded.');
const mark=await loadImage(await readFile('public/brand/qilivo-mark.svg'));
const nonLatinFonts = {
  hi:['Noto Sans Devanagari','Nirmala UI','Mangal','Kohinoor Devanagari'],
  ja:['Noto Sans CJK JP','Noto Sans JP','Yu Gothic','Meiryo','MS Gothic','Hiragino Sans'],
  ko:['Noto Sans CJK KR','Noto Sans KR','Malgun Gothic','Apple SD Gothic Neo'],
};
async function fontStack(locale) {
  const candidates = nonLatinFonts[locale.slug];
  if (!candidates) return '"'+family+'", sans-serif';
  const systemFont = candidates.find(name => GlobalFonts.has(name));
  if (systemFont) return '"'+family+'", "'+systemFont+'", sans-serif';
  const packageName = {hi:'noto-sans-devanagari',ja:'noto-sans-jp',ko:'noto-sans-kr'}[locale.slug];
  const directory = resolve('node_modules/@fontsource-variable',packageName,'files');
  const files = (await readdir(directory)).filter(name => name.endsWith('-wght-normal.woff2')).sort();
  // Google distributes CJK fonts as Unicode subsets. A distinct alias per file
  // allows the renderer to fall through to the subset containing each glyph.
  const aliases = files.map((file,index) => {
    const alias = 'Qilivo '+locale.slug+' subset '+index;
    if (!GlobalFonts.registerFromPath(join(directory,file),alias))
      throw Error('Could not register the share-card font '+file);
    return '"'+alias+'"';
  });
  if (!aliases.length) throw Error('Missing localized share-card fonts in '+directory);
  return ['"'+family+'"',...aliases,'sans-serif'].join(', ');
}

function wrap(ctx,title,locale,size,stack) {
  ctx.font='620 '+size+'px '+stack;
  const segmenter = new Intl.Segmenter(locale.tag,{granularity:'word'});
  const lines = [];
  let line='';
  for (const {segment} of segmenter.segment(title)) {
    if (ctx.measureText((line+segment).trim()).width <= width-2*padding || !line) line += segment;
    else { lines.push(line.trim()); line=segment.trimStart(); }
  }
  if (line.trim()) lines.push(line.trim());
  return lines;
}

function constrainedText(ctx,copy,x,y,space,size,stack,weight) {
  while (size>12) {
    ctx.font=weight+' '+size+'px '+stack;
    if (ctx.measureText(copy).width<=space) break;
    size--;
  }
  ctx.fillText(copy,x,y);
}

function drawCard(title,category,slogan,locale,stack) {
  const canvas=createCanvas(width,height), ctx=canvas.getContext('2d');
  ctx.fillStyle='#f8f7f2';ctx.fillRect(0,0,width,height);
  ctx.drawImage(mark,padding,49,51,51);
  ctx.fillStyle='#19251e';ctx.font='720 47px "'+family+'"';ctx.fillText('Qilivo',padding+65,91);
  ctx.strokeStyle='#b6bcaf';ctx.lineWidth=2;
  ctx.beginPath();ctx.moveTo(padding,132);ctx.lineTo(width-padding,132);ctx.stroke();
  ctx.fillStyle='#39563e';constrainedText(ctx,category,padding,197,width-2*padding,30,stack,570);
  let size=84;
  let lines=wrap(ctx,title,locale,size,stack);
  const fits = () => lines.every((line,index) => {
    const y=242+size*.82+index*size*1.18, m=ctx.measureText(line);
    return padding-m.actualBoundingBoxLeft>=60 && padding+m.actualBoundingBoxRight<=width-60 &&
      y-m.actualBoundingBoxAscent>=205 && y+m.actualBoundingBoxDescent<=505;
  });
  while (size>22 && !fits()) {size-=2;lines=wrap(ctx,title,locale,size,stack);}
  if (!fits()) throw Error('Text exceeds the share-card frame: '+locale.tag+' / '+title);
  ctx.fillStyle='#19251e';
  lines.forEach((line,i)=>ctx.fillText(line,padding,242+size*.82+i*size*1.18));
  ctx.fillStyle='#244f37';ctx.fillRect(0,526,width,104);ctx.fillStyle='#f8f7f2';
  constrainedText(ctx,slogan,padding,588,width-2*padding-200,28,stack,530);
  ctx.textAlign='right';ctx.font='530 28px "'+family+'"';ctx.fillText('qilivo.com',width-padding,588);
  return canvas.toBuffer('image/png');
}

const cards=[
  ...sitePages.map(page=>[page.path,page.cardTitle,page.cardSection]),
  ...hubs.map(h=>[h.url,h.name,'Tool directory']),
  ...tools.map(t=>[toolUrl(t),t.name,hubFor(t.category).name]),
];
function cardBitmap(card,locale,dictionary,stack) {
  const lookup=key => {
    if (!dictionary) return key;
    if (!dictionary[key]) throw Error(locale.tag+' share-card translation missing: '+key);
    return dictionary[key];
  };
  const [,title,category] = card;
  return drawCard(lookup(title),lookup(category),lookup('Useful tools. Your data stays yours.'),locale,stack);
}
export async function shareImageFor(route,locale,dictionary) {
  const card = cards.find(([source]) => route === source);
  return card ? cardBitmap(card,locale,dictionary,await fontStack(locale)) : null;
}
export async function generateCards({locale=locales[0],root='public',dictionary} = {}) {
  const stack=await fontStack(locale);
  for (const card of cards) {
    const [route] = card;
    const localized=localizedPath(route,locale);
    const name=localized==='/' ? 'home' : localized.slice(1,-1);
    const path=join(root,'share-cards',name+'.png');
    await mkdir(dirname(path),{recursive:true});
    await writeFile(path,cardBitmap(card,locale,dictionary,stack));
  }
  console.log('Prepared '+cards.length+' '+locale.tag+' images at '+width+' × '+height+'.');
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  await generateCards();
