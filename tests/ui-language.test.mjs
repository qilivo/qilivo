import test from 'node:test';
import assert from 'node:assert/strict';
import {message,configureWorker} from '../src/lib/ui-language.mjs';
import {transformMessages,uiMessagesPlugin} from '../scripts/ui-messages.mjs';

test('locale interpolation preserves the order chosen by a translator and treats input as data',()=>{
  globalThis.QilivoMessages={'Compare {0} with {1}':'{1} ⇄ {0}'};
  try{assert.equal(message('Compare {0} with {1}','a{1} <&','秘密'),'秘密 ⇄ a{1} <&');}
  finally{delete globalThis.QilivoMessages;}
  assert.equal(message('Download {0}','{1}.pdf'),'Download {1}.pdf');
});
test('application text and expressions are extracted from authored sites only',()=>{
  const keys=new Set();
  const code="out.textContent=userText; status.textContent='Ready for '+file.name; select.value='Ready'; const result=JSON.stringify({name:input.value});";
  const src=transformMessages(code,'/project/src/lib/sample.ts',k=>keys.add(k));
  assert.deepEqual([...keys],['Ready for {0}']);
  assert.match(src,/out\.textContent=userText/);
  assert.match(src,/select\.value='Ready'/);
});
test('worker receives only the local dictionary before processing begins',()=>{
  const sent=[],worker={postMessage:x=>sent.push(x)};
  assert.equal(configureWorker(worker),worker);assert.equal(sent.length,0);
  globalThis.QilivoMessages={Clear:'Effacer'};
  try{configureWorker(worker);assert.deepEqual(sent,[{qilivoLocaleMessages:{Clear:'Effacer'}}]);}
  finally{delete globalThis.QilivoMessages;}
});
test('Vite dev worker URLs install the locale listener before the tool handler',()=>{
  const plugin=uiMessagesPlugin();
  for(const suffix of ['', '?worker_file&type=module','?worker_file&type=module&t=123']){
    const result=plugin.transform('self.onmessage = handleInput;', '/project/src/lib/json-diff.worker.ts'+suffix);
    assert.match(result.code,/listenForLocale\(\);[\s\S]*self\.onmessage/);
  }
});

