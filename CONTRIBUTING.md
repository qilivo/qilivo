# Contributing to Qilivo

Small, reproducible improvements to tools, translations, accessibility and documentation are welcome.

## Report a problem safely

Use a built-in example or invent a short input that reproduces the problem. Include the tool path, interface language, browser version, steps, expected behavior and actual behavior. For a layout issue, include the viewport width and zoom level.

Public reports are visible to others. Never attach a personal photo, document, archive, medical record, credential or private URL. Leave out local file paths, tokens and raw logs. If you cannot reproduce a problem with invented data, describe the file type and the symptom instead.

For a sensitive issue, use the [private contact form](https://qilivo.com/contact/) for a brief description. Do not send files, secrets or personal records.

## Make a change

1. Follow the [setup instructions](README.md#run-a-local-copy). Make one focused change at a time.
2. Find the tool in `src/data/` and its component or operation in `src/components/` or `src/lib/`. Preserve existing paths and tool identifiers.
3. For interface changes, update the relevant translations in `src/i18n/messages/`. Keep placeholders, units and limits accurate. If runtime messages change, regenerate their index with `node scripts/ui-messages.mjs src/i18n/runtime-keys.json`.
4. Add a regression test using synthetic inputs. Check an expected result and an error case. Confirm that changing an input clears stale results.
5. Run `pnpm check`, `pnpm test` and `pnpm build`. Test affected flows in `pnpm preview`. For page or navigation changes, run `node tests/seo-navigation.mjs` after the build.

## Before opening a pull request

- Explain the visitor’s problem and how the proposed change solves it. Include the tests you ran and any checks still outstanding.
- Try keyboard-only navigation and a narrow screen. Check long translations, visible focus, status updates and clear error recovery.
- Keep file contents, filenames, search terms and form fields out of analytics. Disclose network requests that a tool needs to perform its task.
- Keep generated assets, local settings, personal data and test reports out of the change. Retain attribution and license notices for dependencies and assets.
- Use synthetic data in any example. Check that screenshots show only the application and contain no private information.
