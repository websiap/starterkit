# Ruang CMS handoff

Updated: 2026-11-29  
Branch: `usecase/cms`

## Current state

[SPEC.md](SPEC.md) holds the approved direction. [PLAN.md](PLAN.md) tracks step status. The interactive prototype in [prototypes/](prototypes/index.html) shows the intended screens (serve the folder, for example `python3 -m http.server`). The review artifact: https://claude.ai/artifact/UXjEf1S5txH3rfEwcAkeBr.

Every step of the plan (Phases 1 to 5) is done and pushed, including the Step 4.3 MCP Inspector run (results in PLAN.md). Nothing is deployed, and no release tag exists.

- `src/features/cms/content-types/`: the definition contract (`parseDefinition`, `LIMITS`), list, detail, dry run, and activation of compatible changes. The dry run calls `entryConflicts` (entries) and `templateConflicts` (templates). These are circular imports between `server.ts` files, which is safe because they export only functions.
- `src/features/cms/entries/`: `contract.ts` (`parseEntryData`, `parseEntryInput`, `slugify`, `RESERVED_SEGMENTS`), `server.ts` (write rules, `boundSegments` for root slugs of `/*path` types, `referenceErrors`, `insertRevision`), and `http.ts`.
- `src/features/cms/media/`: `contract.ts` (limits, `sniffImage`), `server.ts`, `http.ts`, and `testing.ts` (upload helpers for tests).
- `src/features/cms/templates/`: `contract.ts` (catalog, `checkLayout`, `bindable`, `safeUrl`, `PATTERN`), `server.ts` (revisions, bindings, `resolvePath`, `previewTemplate`, `PublicData`), `render.tsx`, `TemplatePage.tsx`, `routes.ts` (file-route conflicts, Worker side), and `http.ts`. The public fallback `routes/public/[...path].tsx` serves bindings only.
- `src/features/cms/migrations/`: `contract.ts` (document parser, `CONVERTERS`, `planMigration`, `transform`, `renameBindings`, `MIGRATION_LIMITS`), `server.ts` (drafts, `prepare` for the dry run, `activateMigration`), and `http.ts`. Activation needs the dry run's token.
- `src/features/cms/builtin.ts`: the built-in `kategori`, `artikel`, and `halaman` types, their templates, and the bindings `/`, `/posts/:slug`, and `/*path`, seeded by `cms_0008_builtin_types`. The legacy features are gone (`cms_0009_drop_legacy`).
- `src/features/cms/tools.ts`: the MCP tools, all `access: 'admin'`. The write tools are `cms.entries_create`, `cms.entries_save_draft`, `cms.templates_save_draft`, and `cms.migrations_save_draft`; `tools.test.ts` pins that list.
- `src/features/cms/admin/{types,entries,media,templates,migrations}/` and `admin/Dashboard.tsx`: the admin. It must stay under `features/cms/admin/`, because Tailwind scans only `features/*/admin/**` (`src/ui/style.css`, a file from `main`).
- Migrations: `cms_0001` to `cms_0003` (legacy, kept), `cms_0004_content_types` to `cms_0007_templates`, `cms_0008_builtin_types`, `cms_0009_drop_legacy`, `cms_0010_migrations`, and `cms_0011_entry_revision_migrate` (rebuilds `cms_entry_revisions` so its CHECK accepts `migrate`). Public template styles: `src/project/cms-templates.css`, linked from `src/project/head.tsx`. R2 binding `MEDIA` (bucket `ruang-cms-media`), typed in `src/project/env.d.ts`.
- CMS writes that touch several rows run inside `storage.transactionSync` (`atomic` in `plugin.ts`).
- Tests: `src/features/cms/{content-types,entries,media,templates,builtin,tools,migrations}.test.ts`. Test types must not use the built-in IDs. The full suite passes.
- [RECOVERY.md](RECOVERY.md): SQL and R2 backup, restore, and the `/api/admin/media/check` verification.

## Resume here

The plan is complete. Next candidates, none started:

1. The MCP consent page describes only notes (`SCOPE_TEXT` in `src/features/mcp/consent.tsx`, from `main`). Let plugins describe their tool access: a filter or slot made on `main` first, then `bun run sync-main`.
2. Run the branch release checks before the first release (`bun run release --dry-run`), and tag `cms/v0.1.0` only when asked.

## Useful context

- Local dev: the `admin` account exists in `.wrangler/state`. The migrations upgraded its data, which holds: a `produk` type (schema v3 after a rename and its reverse), entries, two images, a `produk-detail` template on `/katalog/:slug`, built-in content (an article, a category, the pages `/tentang` and `/tentang/tim`), and two activated migrations. Browser checks used Playwright from a scratch folder, with the cached Chromium in `~/.cache/ms-playwright`. The dev server can miss a request during an HMR page reload; retry before you debug.
- The entry editor is at `/admin/types/<type>/entries/<id>` (`entryPath` in `admin/entries/shared.tsx`), so the sidebar and breadcrumb pick the type's nav entry; a URL whose type does not match the entry shows the 404 page.
- Field errors come back as `{ error, fields }` with status 400. A stale write returns 409 with `current`. A blocked delete returns 409 with `blocked: { children, references }`. A migration activation that fails returns 409 with `dryRun`.
- The RPC stub type flattens some result unions (for example `ActivateMigration`). The route casts to the server's declared type.
- `src/features/cms/plugin.ts` owns CMS migrations and RPC declarations. Do not change applied migration names, and do not edit `builtin.ts` values to change a database (the seed has run).
- Ruang keeps content and templates in SQLite and uses R2 only for media bytes.
- Tool errors carry only a code and a message, so field errors and conflicts are spelled out in the message.
- Tool schemas describe nullable fields with `anyOf` (`nullable()` in `tools.ts`), not type arrays: the MCP Inspector flags type arrays as not portable.
- MCP Inspector runs: see `docs/mcp/HANDOFF.md` ("Running the Inspector"). Local data holds the Inspector's draft article, and MCP is switched off again in the settings.
