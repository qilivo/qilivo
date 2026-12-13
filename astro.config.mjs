import { defineConfig } from 'astro/config';
import {handleLocal} from './scripts/local-preview.mjs';
import {uiMessagesPlugin} from './scripts/ui-messages.mjs';
import {devLanguageAssets} from './scripts/dev-languages.mjs';
import {workerLicenses} from './scripts/worker-licenses.mjs';

export default defineConfig({
  site: process.env.SITE_URL || 'https://qilivo.com',
  output: 'static',
  trailingSlash: 'always',
  devToolbar: { enabled: false },
  // Astro 7 removes the white space between inline elements by default ('jsx'), which
  // would join words on every page. Keep the white space handling of Astro 6.
  compressHTML: true,
  build: { inlineStylesheets: 'never' },
  vite: {
    plugins: [uiMessagesPlugin(),devLanguageAssets(),{name:'qilivo-local-tools',configureServer(server) {
      server.middlewares.use((req,res,next) => req.url?.startsWith('/_local/') ? void handleLocal(req,res) : next());
    }}],
    worker: {format:'es', plugins: () => [uiMessagesPlugin(),workerLicenses()]}, build: { license: { fileName: 'third-party-licenses.txt' } }
  }
});
