# Ruang CMS handoff

Updated: 2026-11-29  
Branch: `usecase/cms`

## Current state

[SPEC.md](SPEC.md) holds the approved direction. [PLAN.md](PLAN.md) tracks step status. The interactive prototype in [prototypes/](prototypes/index.html) shows the intended screens (serve the folder, for example `python3 -m http.server`). The template catalog that was built is in SPEC §3, "Template contract". The review artifact: https://claude.ai/artifact/UXjEf1S5txH3rfEwcAkeBr.

Phases 1 and 2 (Steps 1.1 to 2.3) are done and pushed. Nothing is deployed. Phase 3 is next.

- `src/features/cms/content-types/`: the definition contract (`parseDefinition`, `LIMITS`), list, detail, dry run, and activation. The dry run calls `entryConflicts` from `entries/server.ts`. That makes a circular import between the two `server.ts` files, which is safe because both export only functions.
- `src/features/cms/entries/`: `contract.ts` (`parseEntryData`, `parseEntryInput`, `slugify`, `RESERVED_SEGMENTS`), `server.ts` (write rules and `findPublishedEntry`), and `http.ts` (route helpers).
- `src/features/cms/media/`: `contract.ts` (limits, `sniffImage`), `server.ts` (records, uses, public lookup), and `http.ts` (serves bytes from R2).
- `src/features/cms/templates/`: `contract.ts` (catalog, `checkLayout`, `bindable`, `safeUrl`, `PATTERN`), `server.ts` (revisions, bindings, `resolvePath`, `previewTemplate`, `PublicData` that builds the render input), `render.tsx`, `TemplatePage.tsx`, `routes.ts` (file-route conflicts, Worker side), and `http.ts`. The public fallback `routes/public/[...path].tsx` tries `cmsResolvePath` first, then the legacy pages.
- `src/features/cms/admin/{types,entries,media,templates}/`: the generic admin. It must stay under `features/cms/admin/`, because Tailwind scans only `features/*/admin/**` (`src/ui/style.css`, a file from `main`).
- Migrations: `cms_0004_content_types`, `cms_0005_entries`, `cms_0006_media`, and `cms_0007_templates`. Public template styles: `src/project/cms-templates.css`, linked from `src/project/head.tsx` (plain CSS, since Tailwind does not scan public pages). R2 binding `MEDIA` (bucket `ruang-cms-media`), typed in `src/project/env.d.ts`.
- CMS content type and entry writes run inside `storage.transactionSync` (`atomic` in `plugin.ts`).
- Tests: `src/features/cms/{content-types,entries,media,templates}.test.ts`, with upload helpers in `media/testing.ts` (importing a `.test.ts` file would register its tests twice). The full suite passes.
- [RECOVERY.md](RECOVERY.md): SQL and R2 backup, restore, and the `/api/admin/media/check` verification.

The legacy post, category, and page features are untouched and still serve the site.

## Resume here

Phase 3, Step 3.1: the built-in article, category, and page types with their templates and bindings for `/`, `/posts/:slug`, and `*path`, seeded by an append-only migration. `/` and `/posts/:slug` are file routes today, so `fileRouteConflict` refuses them until Step 3.2 removes the legacy files. Seed the bindings in the migration, not through the API.

## Useful context

- Local dev: the `admin` account exists in `.wrangler/state`, with a `produk` type, entries, two images, the `produk-detail` template, and a `/katalog/:slug` binding from the browser checks. Browser checks used Playwright from a scratch folder, with the cached Chromium in `~/.cache/ms-playwright`.
- Field errors come back as `{ error, fields: { <field>|slug|parent|data: message } }` with status 400. A stale write returns 409 with `current` (the latest entry), so the editor keeps its input. A blocked delete returns 409 with `blocked: { children, references }`.
- A save with an empty `slug` gets one suggested from the title field.
- `src/features/cms/plugin.ts` owns CMS migrations and RPC declarations. Do not change applied migration names.
- `src/features/cms/cms.test.ts` covers the legacy features. Use it as the reference for the Phase 3 built-in types.
- Ruang keeps content and templates in SQLite and uses R2 only for media bytes.
- The starter's `mcp` plugin is merged. Phase 4 adds only `src/features/cms/tools.ts`.
