import {readFile} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {locales,localizedPath,sitePages} from '../src/data/locales.mjs';
import {hubs} from '../src/data/navigation.ts';
import {tools,toolUrl} from '../src/data/tools.ts';

export const englishRoutes = new Set([...sitePages.map(page=>page.path),'/404.html',...hubs.map(h=>h.url),...tools.map(toolUrl)]);
const pages = new Map();
for (const locale of locales) for (const route of englishRoutes)
  pages.set(localizedPath(route,locale),{locale,route});

export function devRoute(pathname) {
  const known = pages.get(pathname);
  if (known) return known;
  const locale = locales.find(l => l.slug !== 'en' && pathname.startsWith('/'+l.slug+'/'));
  return locale ? {locale,route:'/404.html'} : null;
}

export async function devDictionary(locale) {
  if (locale.slug === 'en') return null;
  return JSON.parse(await readFile(resolve('src/i18n/messages',locale.slug+'.json'),'utf8'));
}

// Serve only the project's language assets. A fresh checkout can preview a
// translated page without building the production directory first.
export function devLanguageAssets() {
  return {name:'qilivo-language-dev-assets',apply:'serve',configureServer(server) {
    server.middlewares.use(async (req,res,next) => {
      if (!['GET','HEAD'].includes(req.method)) return next();
      try {
        const url = new URL(req.url,'http://localhost');
        const send = (type,body) => {
          res.setHeader('Content-Type',type);res.setHeader('Cache-Control','no-store');
          res.setHeader('X-Content-Type-Options','nosniff');
          res.end(req.method === 'HEAD' ? undefined : body);
        };
        if (url.pathname === '/sitemap.xml') {
          const origin = new URL(process.env.SITE_URL || 'https://qilivo.com').origin;
          const index = [...pages.entries()].filter(([,entry]) => entry.route !== '/404.html')
            .map(([path])=>'<url><loc>'+origin+path+'</loc></url>').join('');
          return send('application/xml; charset=utf-8','<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+index+'</urlset>');
        }
        const dictionary = /^\/i18n\/([a-z-]+)\.js$/.exec(url.pathname);
        const locale = dictionary && locales.find(l => l.slug !== 'en' && l.slug === dictionary[1]);
        if (locale) return send('text/javascript; charset=utf-8','globalThis.QilivoMessages=Object.freeze('+JSON.stringify(await devDictionary(locale))+');');
        const font = /^\/fonts\/lang\/(hi|ja|ko)\/(font\.css|LICENSE\.txt|files\/[a-z0-9-]+\.woff2)$/.exec(url.pathname);
        if (font) {
          const name = {hi:'noto-sans-devanagari',ja:'noto-sans-jp',ko:'noto-sans-kr'}[font[1]];
          const file = font[2]==='font.css' ? 'wght.css' : font[2]==='LICENSE.txt' ? 'LICENSE' : font[2];
          const source = join('node_modules/@fontsource-variable',name,file);
          if (file === 'wght.css') {
            const [family,ui] = await Promise.all([readFile(source,'utf8'),readFile(join('public/fonts/ui',font[1]+'.css'),'utf8')]);
            return send('text/css; charset=utf-8',family+'\n'+ui);
          }
          return send(file.endsWith('.woff2') ? 'font/woff2' : 'text/plain; charset=utf-8',await readFile(source));
        }
        const image = /^\/share-cards\/([a-z0-9/-]+)\.png$/.exec(url.pathname);
        if (image) {
          const page = pages.get('/'+image[1]+'/');
          if (page && page.locale.slug !== 'en') {
            const {shareImageFor} = await import('./share-images.mjs');
            const bytes = await shareImageFor(page.route,page.locale,await devDictionary(page.locale));
            if (bytes) return send('image/png',bytes);
          }
        }
        return next();
      } catch (error) {return next(error);}
    });
  }};
}
