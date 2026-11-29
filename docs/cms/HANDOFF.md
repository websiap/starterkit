# Ruang CMS handoff

Updated: 2026-11-29  
Branch: `usecase/cms`

## Current state

[SPEC.md](SPEC.md) holds the approved direction. [PLAN.md](PLAN.md) tracks step status. The interactive prototype in [prototypes/](prototypes/index.html) shows the intended screens (serve the folder, for example `python3 -m http.server`). Its node catalog for Step 2.1 is still a proposal. The review artifact: https://claude.ai/artifact/UXjEf1S5txH3rfEwcAkeBr.

Steps 1.1 and 1.2 are done. Step 1.2 is committed locally; push it if it is not on origin. Nothing is deployed. There is no admin UI for the generic model yet: everything is API and Durable Object RPC.

- `src/features/cms/content-types/`: the definition contract (`parseDefinition`, `LIMITS`), list, detail, dry run, and activation. The dry run calls `entryConflicts` from `entries/server.ts`. That makes a circular import between the two `server.ts` files, which is safe because both export only functions.
- `src/features/cms/entries/`: `contract.ts` (`parseEntryData`, `parseEntryInput`, `slugify`, `RESERVED_SEGMENTS`), `server.ts` (write rules and `findPublishedEntry`), and `http.ts` (Worker-side response helpers for the routes).
- Migrations: `cms_0004_content_types` and `cms_0005_entries`. `cms_entries` holds the draft and published routing (revision, slug, parent). `cms_entry_revisions` holds every revision with its data as JSON. The draft is always the highest revision number.
- Routes: `/api/admin/types` (list, `dry-run`, activate, `:id`, `:id/export`, `:id/entries`) and `/api/admin/entries/:id` (GET, PUT, DELETE `?expectedRevision=N`, `publish`, `unpublish`, `restore`).
- CMS content type and entry writes run inside `storage.transactionSync` (`atomic` in `plugin.ts`), because the starter's `write(...)` takes the lock but opens no transaction.
- Tests: `src/features/cms/content-types.test.ts` and `src/features/cms/entries.test.ts`. The full suite passes.

The legacy post, category, and page features are untouched and still serve the site.

## Resume here

1. Step 1.3: the generic admin. Build the content type list, the paginated entry list (`ListPage` from `/api/admin/types/:id/entries`), and the generated form with the starter's form and table components. Add the R2 binding, the media table and library, and the image picker. Then let `parseEntryData` accept image IDs: today it rejects every image value, and the server must check that the media record exists. Use the prototype screens `app-tipe`, `app-entri`, `app-editor`, and `app-media` as the reference.
2. Settle the media limits (PLAN, "Decisions before implementation").

## Useful context

- Field errors come back as `{ error, fields: { <field>|slug|parent|data: message } }` with status 400. A stale write returns 409 with `current` (the latest entry), so the editor keeps its input. A blocked delete returns 409 with `blocked: { children, references }`.
- A save with an empty `slug` gets one suggested from the title field.
- `src/features/cms/plugin.ts` owns CMS migrations and RPC declarations. Do not change applied migration names.
- `src/features/cms/cms.test.ts` covers the legacy features. Use it as the reference for the Phase 3 built-in types.
- Ruang keeps content and templates in SQLite and uses R2 only for media bytes.
- The starter's `mcp` plugin is merged. Phase 4 adds only `src/features/cms/tools.ts`.
