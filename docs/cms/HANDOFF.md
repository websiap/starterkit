# Ruang CMS handoff

Updated: 2026-11-29  
Branch: `usecase/cms`

## Current state

[SPEC.md](SPEC.md) holds the approved direction. [PLAN.md](PLAN.md) tracks step status. The interactive prototype in [prototypes/](prototypes/index.html) shows the intended screens (serve the folder, for example `python3 -m http.server`). Its node catalog for Step 2.1 is still a proposal. The review artifact: https://claude.ai/artifact/UXjEf1S5txH3rfEwcAkeBr.

Phase 1 (Steps 1.1 to 1.4) is done and pushed. Nothing is deployed. Phase 2 is next.

- `src/features/cms/content-types/`: the definition contract (`parseDefinition`, `LIMITS`), list, detail, dry run, and activation. The dry run calls `entryConflicts` from `entries/server.ts`. That makes a circular import between the two `server.ts` files, which is safe because both export only functions.
- `src/features/cms/entries/`: `contract.ts` (`parseEntryData`, `parseEntryInput`, `slugify`, `RESERVED_SEGMENTS`), `server.ts` (write rules and `findPublishedEntry`), and `http.ts` (route helpers).
- `src/features/cms/media/`: `contract.ts` (limits, `sniffImage`), `server.ts` (records, uses, public lookup), and `http.ts` (serves bytes from R2).
- `src/features/cms/admin/{types,entries,media}/`: the generic admin. It must stay under `features/cms/admin/`, because Tailwind scans only `features/*/admin/**` (`src/ui/style.css`, a file from `main`).
- Migrations: `cms_0004_content_types`, `cms_0005_entries`, and `cms_0006_media`. R2 binding `MEDIA` (bucket `ruang-cms-media`), typed in `src/project/env.d.ts`.
- CMS content type and entry writes run inside `storage.transactionSync` (`atomic` in `plugin.ts`).
- Tests: `src/features/cms/{content-types,entries,media}.test.ts`. The full suite passes.
- [RECOVERY.md](RECOVERY.md): SQL and R2 backup, restore, and the `/api/admin/media/check` verification.

The legacy post, category, and page features are untouched and still serve the site.

## Resume here

Phase 2, Step 2.1: the template contract and renderer. Use `docs/cms/prototypes/assets/render.js` (node catalog proposal) and `app-template.html`. Choose a Markdown library that renders without raw HTML (none is installed).

## Useful context

- Local dev: the `admin` account exists in `.wrangler/state`, with a `produk` type, one entry, and two images from the Step 1.4 run. Browser checks used Playwright from a scratch folder, with the cached Chromium in `~/.cache/ms-playwright`.
- Field errors come back as `{ error, fields: { <field>|slug|parent|data: message } }` with status 400. A stale write returns 409 with `current` (the latest entry), so the editor keeps its input. A blocked delete returns 409 with `blocked: { children, references }`.
- A save with an empty `slug` gets one suggested from the title field.
- `src/features/cms/plugin.ts` owns CMS migrations and RPC declarations. Do not change applied migration names.
- `src/features/cms/cms.test.ts` covers the legacy features. Use it as the reference for the Phase 3 built-in types.
- Ruang keeps content and templates in SQLite and uses R2 only for media bytes.
- The starter's `mcp` plugin is merged. Phase 4 adds only `src/features/cms/tools.ts`.
