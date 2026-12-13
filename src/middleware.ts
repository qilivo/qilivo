import {defineMiddleware} from 'astro:middleware';

export const onRequest = defineMiddleware(async (context,next) => {
  // Prerendered production pages use the same localizer once at build time.
  if (!import.meta.env.DEV || !['GET','HEAD'].includes(context.request.method)) return next();
  const {devRoute,devDictionary,englishRoutes} = await import('../scripts/dev-languages.mjs');
  const page = devRoute(context.url.pathname);
  if (!page) return next();
  const {locale,route} = page;
  const errorPage = route === '/404.html';
  const response = locale.slug === 'en' && !errorPage ? await next() : await next(errorPage ? '/404' : route);
  if (!response.headers.get('content-type')?.includes('text/html')) return response;
  const [{localize},dict] = await Promise.all([import('../scripts/localize-site.mjs'),devDictionary(locale)]);
  const body = localize({route,html:await response.text()},locale,englishRoutes,(key: string) => dict?.[key] ?? key);
  const headers = new Headers(response.headers);
  headers.delete('content-length');
  return new Response(body,{status:errorPage ? 404 : response.status,headers});
});
