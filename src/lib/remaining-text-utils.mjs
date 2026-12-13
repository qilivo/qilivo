export function httpUrl(input) {
  let url;
  try { url = new URL(input); } catch { throw new Error('Enter an absolute HTTP or HTTPS URL.'); }
  if (!['http:','https:'].includes(url.protocol) || url.username || url.password) throw new Error('Use an HTTP or HTTPS URL without credentials.');
  return url;
}
export function lines(text) { return text.split(/\r\n|\r|\n/); }
export function integer(text,min,max,label) {
  if (!/^\d+$/.test(text) || !Number.isSafeInteger(Number(text)) || Number(text)<min || Number(text)>max)
    throw new Error(label + ' must be a whole number from ' + min + ' to ' + max + '.');
  return Number(text);
}
export function number(text,label) {
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text.trim()) || !Number.isFinite(Number(text))) throw new Error('Enter a finite number for ' + label + '.');
  return Number(text);
}
export function datasets(v) {
  const docs = [...(v.files || [])];
  if (v.input) docs.unshift({name:'pasted-text.txt',text:v.input});
  if (!docs.length) throw new Error('Choose a text file or paste some text.');
  return docs;
}
export function safeName(value) {return value.replace(/[^\p{L}\p{N}_.-]/gu,'_').replace(/^\.*/,'').slice(0,95) || 'document.txt';}
export function packageFiles(files,filename,extra={}) {
  const total=files.reduce((n,f)=>n+f.text.length,0);
  if (total>12_000_000) throw new Error('The result exceeds 12 million characters. Try fewer documents.');
  const sample=files.map(f=>'— '+f.name+' —\n'+f.text.slice(0,15000)+(f.text.length>15000?'\n… Preview shortened.':'')).join('\n\n').slice(0,35000);
  return {text:sample,files,filename,...extra};
}
