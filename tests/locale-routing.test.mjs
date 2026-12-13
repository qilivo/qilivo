import test from 'node:test';
import assert from 'node:assert/strict';
import {parse} from 'parse5';
import {locales,localizedPath} from '../src/data/locales.mjs';
import {localize} from '../scripts/localize-site.mjs';
import {devRoute,englishRoutes} from '../scripts/dev-languages.mjs';

const routes = new Set(['/','/about/','/support/','/en/pdf/','/en/pdf/merge/','/404.html']);
const fr = locales.find(l => l.slug === 'fr');
const br = locales.find(l => l.slug === 'pt-br');
const hi = locales.find(l => l.slug === 'hi');
const source = '<!doctype html><html lang="en"><head><title>Merge PDF</title><meta http-equiv="Content-Security-Policy" content="form-action \'none\'"><meta name="referrer" content="no-referrer"><link rel="canonical" href="https://qilivo.com/en/pdf/merge/"><meta property="og:image" content="original.png"><script type="module" src="/tool.js"></script></head>'+
  '<body><header><div><a href="/">Qilivo</a><nav></nav></div></header><main><h1>Merge PDF</h1><a href="/about/#privacy">Privacy</a><a href="/downloads/source.tar.gz">Source</a><a href="https://example.org/">External</a><noscript><p>Enable JavaScript</p></noscript>'+
  '<select><option>Portrait</option><option value="auto">Automatic</option></select><input value="Private example" placeholder="Enter text"><textarea>Untouched input</textarea><pre>Keep this code</pre>'+
  '<script type="application/ld+json">{"@type":"BreadcrumbList","itemListElement":[{"name":"Merge PDF","item":"https://qilivo.com/en/pdf/merge/"}]}</script></main></body></html>';
const lookup = key => ({'Merge PDF':'Fusionner les PDF','Portrait':'Vertical','Enable JavaScript':'Activer JavaScript','Enter text':'Saisir du texte'}[key] || key);
function page(route,locale) {
  const output = localize({route,html:source},locale,routes,lookup);
  return {output,dom:parse(output,{scriptingEnabled:false})};
}

test('every planned language preserves stable tool IDs and uses its own home', () => {
  assert.equal(locales.length,11);
  assert.equal(localizedPath('/en/pdf/merge/',fr),'/fr/pdf/merge/');
  assert.equal(localizedPath('/about/',br),'/pt-br/about/');
  assert.equal(localizedPath('/',br),'/pt-br/');
  assert.equal(br.tag,'pt-BR');
  assert.equal(localizedPath('/en/pdf/merge/',locales[0]),'/en/pdf/merge/');
});
test('support has a stable public route, statically translated links and matching language alternatives', () => {
  assert.ok(englishRoutes.has('/support/'));
  const template = {
    route:'/support/',
    html:'<head><link rel="canonical" href="/support/"><meta property="og:image" content="original.png"></head>' +
      '<body><header><nav><a href="/support/#ways">Support Qilivo</a></nav></header>' +
      '<main><h1 id="ways">Support Qilivo</h1><a href="https://www.patreon.com/example">Patreon</a></main></body>',
  };
  for (const locale of locales) {
    const route = locale.slug === 'en' ? '/support/' : '/' + locale.slug + '/support/';
    assert.deepEqual(devRoute(route),{locale,route:'/support/'});
    const output = localize(template,locale,englishRoutes,key => key);
    assert.ok(output.includes('href="'+route+'#ways"'));
    assert.ok(output.includes('rel="canonical" href="https://qilivo.com'+route+'"'));
    assert.ok(output.includes('/share-cards'+route.slice(0,-1)+'.png'));
    assert.ok(output.includes('hreflang="x-default" href="https://qilivo.com/support/"'));
    assert.ok(output.includes('href="https://www.patreon.com/example"'));
    assert.ok(!output.includes('WebApplication'));
  }
});
test('regional page localizes metadata and internal links while preserving data and tool behavior', () => {
  const {output} = page('/en/pdf/merge/',fr);
  for (const expected of ['lang="fr"','<title>Fusionner les PDF</title>','/share-cards/fr/pdf/merge.png','href="/fr/about/#privacy"',
    'href="/downloads/source.tar.gz"','href="https://example.org/"','<noscript><p>Activer JavaScript</p></noscript>',
    '<option value="Portrait">Vertical</option>','value="auto"','value="Private example"','placeholder="Saisir du texte"',
    '<textarea>Untouched input</textarea>','<pre>Keep this code</pre>',
    '"name":"Fusionner les PDF","item":"https://qilivo.com/fr/pdf/merge/"']) assert.ok(output.includes(expected),expected);
  assert.equal((output.match(/rel="alternate"/g)||[]).length,12);
  assert.ok(output.includes('hreflang="x-default" href="https://qilivo.com/en/pdf/merge/"'));
  assert.ok(output.indexOf('form-action') < output.indexOf('/i18n/fr.js'));
  assert.ok(output.indexOf('/i18n/fr.js') < output.indexOf('/tool.js'));
});
test('language picker works with no JavaScript and metadata follows the error-page policy', () => {
  const {output} = page('/404.html',hi);
  assert.ok(output.includes('lang="hi"'));
  assert.ok(output.includes('/fonts/lang/hi/font.css'));
  assert.ok(output.includes('<details data-language-picker'));
  assert.ok(output.includes('href="/pt-br/404.html" lang="pt-BR"'));
  assert.ok(!output.includes('rel="alternate"'));
  const english = localize({route:'/',html:source},locales[0],routes,key => key);
  const again = localize({route:'/',html:english},locales[0],routes,key => key);
  assert.equal(again,english);
  assert.ok(!english.includes('/i18n/en.js'));
});
