// Only strings authored by the application are passed here. Values interpolated
// into a message remain opaque and never leave the browser.
export function message(source,...values) {
  const key=source.trim().replace(/\s+/gu,' ');
  const translations=globalThis.QilivoMessages;
  let pattern=translations && Object.hasOwn(translations,key) ? translations[key] : source;
  if(pattern!==source)pattern=source.match(/^\s*/u)[0]+pattern+source.match(/\s*$/u)[0];
  return pattern.replace(/\{(\d+)\}/g,(slot,index)=>index<values.length?String(values[index]):slot);
}

export function configureWorker(worker) {
  if(globalThis.QilivoMessages)worker.postMessage({qilivoLocaleMessages:globalThis.QilivoMessages});
  return worker;
}

export function listenForLocale() {
  if(typeof WorkerGlobalScope==='undefined' || !(globalThis instanceof WorkerGlobalScope))return;
  function initialize(event) {
    if(!Object.hasOwn(event.data ?? {},'qilivoLocaleMessages'))return;
    event.stopImmediatePropagation();
    globalThis.QilivoMessages=Object.freeze(event.data.qilivoLocaleMessages);
    globalThis.removeEventListener('message',initialize,true);
  }
  globalThis.addEventListener('message',initialize,true);
}

