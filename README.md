# Qilivo

Free tools for working with files, photos, PDFs, spreadsheets and text. Choose a tool, try a sample or open a file on your own device. No account is required.

**[Browse all 186 tools](https://qilivo.com/#tools)** · [Inspect a JPEG](https://qilivo.com/en/metadata/photo-view/) · [Compare JSON](https://qilivo.com/en/structured-data/diff/) · [Merge PDFs](https://qilivo.com/en/pdf/merge/)

## Try an example

1. Open the [EXIF Viewer](https://qilivo.com/en/metadata/photo-view/) and select **Try an example**.
2. Inspect the sample camera details and invented GPS coordinates. Select **Remove EXIF from this photo**.
3. Save the JPEG copy. Select **Check the saved copy** and choose the file you just saved.

The sample starts with one EXIF block. The saved copy has zero. Other metadata and visible details in a photo can still reveal where it was taken.

## What runs where

| Tools | Processing |
| --- | --- |
| 182 browser tools | Work in the browser. Some download an additional codec, font or model when needed. |
| Word, Excel and PowerPoint to PDF | Require the local preview and a local installation of LibreOffice. |
| Broken Link Checker | Uses the local preview to request the URL you provide and check links on the same site. The destination can see the requests and your IP address. |

The interface is available in English, German, French, Spanish, Italian, Brazilian Portuguese, Hindi, Japanese, Korean, Dutch and Polish. Language support for OCR, speech recognition and translation varies by tool.

## Run a local copy

This repository contains the Astro website, browser tools, local preview helpers and tests. Use Node.js 24, pnpm 11, Python 3 and a system `tar` command. Run the following from the directory containing `package.json`. If your system uses `python3`, substitute it for `python`.

```sh
pnpm install --frozen-lockfile
python scripts/remaining-media-model.py
node scripts/remaining-text-assets.mjs --fetch
pnpm build
pnpm preview
```

Open [the local preview](http://127.0.0.1:4326/). The two model preparation commands download speech recognition, background removal, embedding and translation assets. Run them before the first build or development session. Large models and generated assets are excluded from this source package.

For Office conversions, install LibreOffice and set `QILIVO_SOFFICE` to its executable if it is outside the standard installation paths. Keep the preview bound to your own device.

## Development and checks

| Command | Purpose |
| --- | --- |
| `pnpm dev` | Start Astro’s development environment after preparing the assets. |
| `pnpm check` | Check Astro and TypeScript diagnostics. |
| `pnpm test` | Run the Node.js test suite. |
| `pnpm build` | Generate the localized static pages, social cards, third-party notices and source download in `dist/`. |
| `node tests/seo-navigation.mjs` | Check links and metadata in a completed build. |
| `node tests/browser.mjs` | Exercise selected browser workflows, downloads and accessibility checks against a completed build. |

For the browser suite, set `CHROME_PATH` to an installed Chromium executable or install the matching browser with `pnpm exec playwright install chromium`. Generated reports stay under `qa/`.

## Hosting and privacy

Use `SITE_URL` to set your own canonical origin before building. Configure a static HTTPS host to serve `dist/`. Keep the localized 404 pages and return HTTP 404 for missing URLs. Four tools need the local preview even when you host the static site.

Tool inputs are separate from the contact form. This package includes the contact interface and excludes the hosted mail relay and analytics service. A static copy cannot deliver contact messages by itself. The analytics client runs only on the official production origin. See [how Qilivo handles data](https://qilivo.com/about/#privacy) for details on the hosted site.

If you run your own copy, review the privacy text and support links. To disable both payment options, set `PUBLIC_ONE_TIME_SUPPORT_URL` and `PUBLIC_PATREON_URL` to empty strings before building. Keep all private settings outside the repository.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for the project layout and review checklist. Use a built-in example or a small invented input when reporting an issue. Please keep personal files, private links, credentials and unredacted logs out of public reports.

## Licenses

Qilivo’s own code is released under the [MIT License](LICENSE). Third-party components and assets retain their respective terms.

- [Interface font sources](public/fonts/ui/SOURCES.txt) and SIL Open Font License texts are in `public/fonts/ui/`.
- [Media components](src/lib/remaining-media-notices.txt) include an MIT-licensed FFmpeg wrapper and a GPL-2.0-or-later FFmpeg core. See the [upstream notices](public/remaining-media-licenses/).
- [Media models](public/remaining-media-models/NOTICE.txt) and [text models](src/lib/remaining-text-models-notices.txt) have separate source and license notices.
- The [EFF passphrase word list](src/lib/text-eff-license.txt) is credited under CC BY 4.0.

The build assembles additional notices in `dist/third-party-licenses.txt`. Keep the applicable credits and notices with redistributed components.
