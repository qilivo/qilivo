import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { clearToolResult, patreonProfile, reportToolResult, showSupportAfterDownload, wireResultSupport } from '../src/lib/support.mjs';
import { locales } from '../src/data/locales.mjs';
import { localize } from '../scripts/localize-site.mjs';
import { supportLinks } from '../src/data/support-links.mjs';

test('one-time contributions and Patreon can be configured independently', () => {
  const once = 'https://checkout.example.org/project?item=7';
  const monthly = 'https://www.patreon.com/c/example';
  assert.deepEqual(supportLinks(), {monthly:null, once:null});
  assert.deepEqual(supportLinks(monthly), {monthly, once:null});
  assert.deepEqual(supportLinks('',once), {monthly:null, once});
  assert.deepEqual(supportLinks(monthly,once+'&utm_source=campaign'), {monthly, once});
  for (const value of ['javascript:alert(1)', 'http://example.org/', 'https://name:pass@example.org/', monthly]) {
    assert.throws(() => supportLinks(monthly,value));
  }
});

test('the result prompt links to the matching support page in every language', async () => {
  const component = await readFile(new URL('../src/components/ResultSupport.astro', import.meta.url), 'utf8');
  const prompt = component.match(/<aside\b[\s\S]*?<\/aside>/)?.[0];
  assert.ok(prompt);
  const html = '<header><nav></nav></header><main>' + prompt + '</main>';
  for (const locale of locales.filter(language => language.slug !== 'en')) {
    const file = new URL('../src/i18n/messages/' + locale.slug + '.json', import.meta.url);
    const messages = JSON.parse(await readFile(file, 'utf8'));
    const translated = localize({route:'/', html}, locale, new Set(['/','/support/']), key => {
      assert.ok(messages[key]?.trim(), locale.tag + ' is missing ' + key);
      return messages[key];
    });
    assert.ok(translated.includes(messages['Support Qilivo']));
    assert.ok(translated.includes('href="/' + locale.slug + '/support/"'));
  }
});

test('the support prompt has no destination when the owner leaves the profile empty', () => {
  for (const value of [undefined, null, '', '   ']) assert.equal(patreonProfile(value), null);
});

test('creator URLs are canonical HTTPS links without tracking parameters or fragments', () => {
  assert.equal(patreonProfile(' https://patreon.com/c/qilivo/?utm_source=tool#section '), 'https://www.patreon.com/c/qilivo');
  assert.equal(patreonProfile('https://www.patreon.com/qilivo'), 'https://www.patreon.com/qilivo');
  assert.equal(patreonProfile('https://patreon.com/user?source=tool&u=12345#about'), 'https://www.patreon.com/user?u=12345');
});

test('malformed or non-HTTPS profile URLs, other hosts, credentials and empty creator paths are rejected', () => {
  for (const value of [
    'not a URL', '/qilivo', 'http://www.patreon.com/qilivo', 'https://example.org/qilivo',
    'https://patreon.com.example.org/qilivo', 'https://member:password@patreon.com/qilivo',
    'https://patreon.com:8443/qilivo', 'https://patreon.com/?utm_source=tool',
    'https://patreon.com/user', 'https://patreon.com/user?u=letters',
  ]) assert.throws(() => patreonProfile(value), undefined, value);
});

// EventTarget exercises subscription, unsubscribe and cancelation without requiring
// a browser installation for the project's unit-test command.
function workspace(wire = showSupportAfterDownload) {
  const panel = new EventTarget(), prompt = {hidden:true}, members = new Set();
  panel.contains = element => members.has(element);
  wire(panel, prompt);
  function click({href,download=true,inPanel=true,canceled=false,element=true}={}) {
    const link={href};
    if (inPanel) members.add(link);
    const clicked=element ? {closest(selector) {
      assert.equal(selector, 'a[download]');
      return href && download ? link : null;
    }} : {};
    const event=new Event('click',{cancelable:true});
    Object.defineProperty(event,'target',{value:clicked});
    if (canceled) event.preventDefault();
    panel.dispatchEvent(event);
  }
  return {panel,prompt,click};
}

test('a completed result shows one prompt until the user clears it or starts another run', () => {
  const {panel, prompt, click} = workspace(wireResultSupport);
  assert.equal(prompt.hidden, true);
  panel.addEventListener('qilivo:result-ready', event => {
    assert.equal(event.bubbles, true);
    assert.equal(event.detail, undefined);
  });
  reportToolResult(panel);
  assert.equal(prompt.hidden, false);
  clearToolResult(panel);
  assert.equal(prompt.hidden, true);
  click({href:'blob:https://qilivo.com/first',canceled:true});
  assert.equal(prompt.hidden, true);
  for (const href of ['blob:https://qilivo.com/second', 'data:text/plain,local']) {
    click({href});
    assert.equal(prompt.hidden, false);
    clearToolResult(panel);
    assert.equal(prompt.hidden, true);
  }
  reportToolResult(panel);
  assert.equal(prompt.hidden, false);
});

test('opening a tool and activating unrelated controls keep support hidden', () => {
  const {prompt,click}=workspace();
  assert.equal(prompt.hidden,true);
  for (const options of [
    {}, {element:false}, {href:'blob:https://qilivo.com/id',download:false},
    {href:'https://qilivo.com/downloads/qilivo-source.tar.gz'}, {href:'https://example.org/report.pdf'},
    {href:'blob:https://qilivo.com/id',inPanel:false}, {href:'blob:https://qilivo.com/id',canceled:true},
  ]) {
    click(options);
    assert.equal(prompt.hidden,true);
  }
  click({href:'blob:https://qilivo.com/id'});
  assert.equal(prompt.hidden,false);
});

test('activating a generated Blob or data download reveals support once', () => {
  for (const href of ['blob:https://qilivo.com/download-id','data:text/plain;charset=utf-8,Report']) {
    const {prompt,click}=workspace();
    click({href});
    assert.equal(prompt.hidden,false);
    prompt.hidden=true;
    click({href});
    assert.equal(prompt.hidden,true);
  }
});
