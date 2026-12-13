import type { APIRoute } from 'astro';
import { tools, toolUrl } from '../data/tools';
import {hubs} from '../data/navigation';
import {sitePages} from '../data/locales.mjs';
export const GET: APIRoute = ({ site }) => new Response(
  '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
  [...sitePages.map(page => page.path), ...hubs.map(hub => hub.url), ...tools.map(toolUrl)].map(path => '<url><loc>' + new URL(path,site).href + '</loc></url>').join('') + '</urlset>',
  {headers:{'Content-Type':'application/xml'}}
);
