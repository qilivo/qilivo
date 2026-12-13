// Identify messages at their authored UI call sites. Data values, filenames, URLs,
// query selectors, input examples and generated documents never enter a translator.
import {parse} from '@babel/parser';
import {readdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,relative,join} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../',import.meta.url));
const normal = str => str.trim().replace(/\s+/gu,' ');
const human = str => /[a-z]{2}/i.test(str) && !/^\s*(?:[.#][\w-]+|data-[\w-]+|https?:\/\/)/i.test(str);
const prop = node => node?.name ?? node?.value;
const staticValue = node => node?.type === 'StringLiteral' ? node.value : null;

function templateFor(node,code) {
  if(!node) return;
  if(node.type === 'StringLiteral') return {pattern:node.value,args:[]};
  if(node.type === 'TemplateLiteral'){
    const args=node.expressions.map(e=>code.slice(e.start,e.end));
    return {pattern:node.quasis.map((s,i)=>s.value.cooked+(i<args.length?'{'+i+'}':'')).join(''),args};
  }
  if(node.type === 'BinaryExpression' && node.operator==='+'){
    const parts=[];
    function terms(n) {
      if(n.type==='BinaryExpression' && n.operator==='+' && (templateFor(n.left,code) || staticValue(n.right)!==null)){
        terms(n.left);terms(n.right);
      } else parts.push(n);
    }
    // Retain arithmetic to the left of the first string as one expression.
    const left=templateFor(node.left,code),right=staticValue(node.right);
    if(!left && right===null)return;
    terms(node.left);terms(node.right);
    const args=[];let pattern='';
    for(const part of parts){
      if(part.type==='StringLiteral')pattern+=part.value;
      else {pattern+='{'+args.length+'}';args.push(code.slice(part.start,part.end));}
    }
    return {pattern,args};
  }
}

export function transformMessages(code,filename,collect=()=>{}){
  const tree=parse(code,{sourceType:'module',plugins:['typescript','importAttributes']});
  const edits=[];
  function add(n,value){edits.push({start:n.start,end:n.end,value});}
  function expression(n){
    if(!n)return;
    if(n.type==='ConditionalExpression'){expression(n.consequent);expression(n.alternate);return;}
    if(n.type==='LogicalExpression'){expression(n.left);expression(n.right);return;}
    if(n.type==='ArrayExpression'){n.elements.forEach(expression);return;}
    const t=templateFor(n,code);
    if(!t || !human(t.pattern) || /[<>]{1}[\w/]|[\r\n].*[\r\n]/u.test(t.pattern))return;
    collect(normal(t.pattern));
    add(n,'__qmsg('+[JSON.stringify(t.pattern),...t.args].join(', ')+')');
  }
  function visit(n){
    if(!n || typeof n!=='object' || !n.type)return;
    const func=prop(n.callee?.property) ?? prop(n.callee);
    if(n.type==='AssignmentExpression' && ['textContent','innerText','ariaLabel','title','placeholder'].includes(prop(n.left?.property)))expression(n.right);
    if(n.type==='ObjectProperty' && ['heading','detail','hint','notice','warning','summary','label','message'].includes(prop(n.key)))expression(n.value);
    if(filename.includes('ExifTool.astro') && n.type==='VariableDeclarator' && n.id.name==='messages')expression(n.init);
    if(filename.endsWith('/exif.mjs') && n.type==='VariableDeclarator' && n.id.name==='values' && n.init?.type==='ArrayExpression')
      for(const row of n.init.elements)if(row.type==='ArrayExpression' && staticValue(row.elements[0]))collect(row.elements[0].value);
    if(n.type==='CallExpression'||n.type==='NewExpression'){
      if(func==='message' && staticValue(n.arguments[0]))collect(normal(n.arguments[0].value));
      if(func==='unit' && filename.endsWith('/unit-converter.ts'))expression(n.arguments[1]);
      if(filename.includes('ExifTool.astro')){
        if(func==='addField'){expression(n.arguments[1]);expression(n.arguments[2]);}
        if(func==='showPhotoMetadata')expression(n.arguments[3]);
        if(['push','unshift'].includes(func) && n.callee.object?.name==='messages')n.arguments.forEach(expression);
      }
      if(func==='Worker' && n.arguments[0]?.callee?.name==='URL' &&
          /(?:[.-]worker)\.ts$/.test(staticValue(n.arguments[0].arguments[0]) || ''))
        add(n,'__qworker('+code.slice(n.start,n.end)+')');
      if(['Error','RangeError','TypeError','Option','setCustomValidity','createTextNode','progress','onProgress','error','fail'].includes(func))expression(n.arguments[0]);
      if(func==='setAttribute' && ['aria-label','title','aria-description','placeholder'].includes(staticValue(n.arguments[0])))expression(n.arguments[1]);
      if(func==='append')n.arguments.forEach(expression);
    }
    Object.values(n).forEach(v=>{if(Array.isArray(v))v.forEach(visit);else if(v?.type)visit(v);});
  }
  visit(tree.program);
  const workerEntry=/(?:[.-]worker)\.ts$/.test(filename);
  if(!edits.length && !workerEntry)return;
  // Outer messages own their interpolation. Do not apply overlapping replacements.
  let result='',end=0;
  for(const edit of edits.sort((a,b)=>a.start-b.start||b.end-a.end)){
    if(edit.start<end)continue;
    result+=code.slice(end,edit.start)+edit.value;end=edit.end;
  }
  return "import {message as __qmsg, configureWorker as __qworker, listenForLocale} from "+JSON.stringify(join(root,'src/lib/ui-language.mjs').replaceAll('\\','/'))+";\n"+(workerEntry?'listenForLocale();\n':'')+result+code.slice(end);
}

export function uiMessagesPlugin(){
  return {name:'qilivo-ui-messages',enforce:'pre',transform(code,id){
    const target=id.replaceAll('\\','/');
    if(!target.includes('/src/') || target.includes('/node_modules/') || target.includes('/ui-language.mjs') || target.includes('/src/i18n/'))return;
    // During development Vite appends ?worker_file&type=module. The locale
    // listener must consume the dictionary before the tool sees any work.
    const [filename,query] = target.split('?');
    const params = new URLSearchParams(query);
    if (['raw','url','worker','sharedworker'].some(key=>params.has(key))) return;
    if(!/\/src\/lib\/[^?]+\.(?:ts|mjs)$/.test(filename) && !(filename.endsWith('.astro') && params.get('type')==='script'))return;
    const adjusted=transformMessages(code,filename);
    return adjusted?{code:adjusted,map:null}:undefined;
  }};
}

if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const set=new Set();
  for(const name of ['src/lib','src/components','src/pages','scripts']){
    const dir=join(root,name);
    for(const item of await readdir(dir,{withFileTypes:true,recursive:true})){
      if(!item.isFile())continue;
      const file=join(item.parentPath,item.name),short=relative(root,file).replaceAll('\\','/');
      if(short.includes('ui-language') || short.startsWith('scripts/') && !['scripts/link-checker.mjs','scripts/remaining-office-service.mjs'].includes(short))continue;
      const source=await readFile(file,'utf8');
      const scripts=short.endsWith('.astro')?[...source.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]):/\.(?:ts|mjs)$/.test(short)?[source]:[];
      for(const code of scripts)transformMessages(code,short,key=>set.add(key));
    }
  }
  const out=resolve(process.argv[2]||'qa/site-review/runtime-translation-source.json');
  await writeFile(out,JSON.stringify([...set].sort(),null,2)+'\n');
  console.log(set.size+' authored runtime messages.');
}
