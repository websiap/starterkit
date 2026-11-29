# Ruang CMS handoff

Updated: 2026-11-29  
Branch: `usecase/cms`

## Current state

[SPEC.md](SPEC.md) holds the approved direction. [PLAN.md](PLAN.md) tracks step status. The interactive prototype in [prototypes/](prototypes/index.html) shows the intended screens (serve the folder, for example `python3 -m http.server`). The template catalog that was built is in SPEC §3, "Template contract". The review artifact: https://claude.ai/artifact/UXjEf1S5txH3rfEwcAkeBr.

Phases 1 to 4 (Steps 1.1 to 4.3) are done and pushed. Nothing is deployed. Phase 5 is next. The Step 4.3 MCP Inspector run has not been done (it needs the interactive OAuth consent in a browser).

- `src/features/cms/content-types/`: the definition contract (`parseDefinition`, `LIMITS`), list, detail, dry run, and activation. The dry run calls `entryConflicts` (entries) and `templateConflicts` (templates). These are circular imports between `server.ts` files, which is safe because they export only functions.
- `src/features/cms/entries/`: `contract.ts` (`parseEntryData`, `parseEntryInput`, `slugify`, `RESERVED_SEGMENTS`), `server.ts` (write rules, `boundSegments` for root slugs of `/*path` types, `findPublishedEntry`), and `http.ts` (route helpers).
- `src/features/cms/media/`: `contract.ts` (limits, `sniffImage`), `server.ts` (records, uses, public lookup), `http.ts` (serves bytes from R2), and `testing.ts` (upload helpers for tests).
- `src/features/cms/templates/`: `contract.ts` (catalog, `checkLayout`, `bindable`, `safeUrl`, `PATTERN`), `server.ts` (revisions, bindings, `resolvePath`, `previewTemplate`, and `PublicData`, which builds the render input), `render.tsx`, `TemplatePage.tsx`, `routes.ts` (file-route conflicts, Worker side), and `http.ts`. The public fallback `routes/public/[...path].tsx` serves bindings only.
- `src/features/cms/builtin.ts`: the built-in `kategori`, `artikel`, and `halaman` types, their templates, and the bindings `/`, `/posts/:slug`, and `/*path`, seeded by `cms_0008_builtin_types`. The legacy posts, categories, and pages are gone (`cms_0009_drop_legacy` drops their tables).
- `src/features/cms/tools.ts`: the MCP tools (reads, plus `cms.entries_create`, `cms.entries_save_draft`, and `cms.templates_save_draft`), all `access: 'admin'`. `tools.test.ts` pins the list of write tools.
- `src/features/cms/admin/{types,entries,media,templates}/` and `admin/Dashboard.tsx`: the admin. It must stay under `features/cms/admin/`, because Tailwind scans only `features/*/admin/**` (`src/ui/style.css`, a file from `main`).
- Migrations: `cms_0001` to `cms_0003` (legacy, kept), then `cms_0004_content_types`, `cms_0005_entries`, `cms_0006_media`, `cms_0007_templates`, `cms_0008_builtin_types`, and `cms_0009_drop_legacy`. Public template styles: `src/project/cms-templates.css`, linked from `src/project/head.tsx`. R2 binding `MEDIA` (bucket `ruang-cms-media`), typed in `src/project/env.d.ts`.
- CMS writes that touch several rows run inside `storage.transactionSync` (`atomic` in `plugin.ts`).
- Tests: `src/features/cms/{content-types,entries,media,templates,builtin,tools}.test.ts`. Test types must not use the built-in ids. The full suite passes.
- [RECOVERY.md](RECOVERY.md): SQL and R2 backup, restore, and the `/api/admin/media/check` verification.

## Resume here

Phase 5, Step 5.1: the migration contract (SPEC §1, "Schema migrations"): append-only tables for migration drafts, the operations, converters, per-entry values, the entry limit, and the dry run with values before and after. Activation today refuses changes that need a migration (`activateContentType` returns `rejected`); Phase 5 adds the path that performs them.

## Useful context

- Local dev: the `admin` account exists in `.wrangler/state`. Its data was upgraded by the migrations: a `produk` type with entries, two images, a `produk-detail` template on `/katalog/:slug`, and built-in content from the Phase 3 browser check (an article, a category, and the pages `/tentang` and `/tentang/tim`). Browser checks used Playwright from a scratch folder, with the cached Chromium in `~/.cache/ms-playwright`.
- Field errors come back as `{ error, fields: { <field>|slug|parent|data: message } }` with status 400. A stale write returns 409 with `current` (the latest entry or template), so the editor keeps its input. A blocked delete returns 409 with `blocked: { children, references }`.
- A save with an empty `slug` gets one suggested from the title field.
- `src/features/cms/plugin.ts` owns CMS migrations and RPC declarations. Do not change applied migration names, and do not edit `builtin.ts` values to change a database (the seed has run).
- Ruang keeps content and templates in SQLite and uses R2 only for media bytes.
- The CMS tools follow `src/features/notes/tools.ts`. Tool errors carry only a code and a message, so field errors and conflicts are spelled out in the message.
