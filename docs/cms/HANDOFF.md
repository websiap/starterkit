# Ruang CMS handoff

Updated: 2027-01-02  
Branch: `usecase/cms`

## Current state

[SPEC.md](SPEC.md) holds the approved direction. [PLAN.md](PLAN.md) tracks step status. The interactive prototype in [prototypes/](prototypes/index.html) shows the intended screens (serve the folder, for example `python3 -m http.server`). The review artifact: https://claude.ai/artifact/UXjEf1S5txH3rfEwcAkeBr.

**New direction (2027-01-02):** the user made the non-technical site owner the audience. SPEC §7 and PLAN Phases 6 to 11 describe it, with the open questions answered; nothing of them is built. MCP, backup restore, and a deployed Worker were not exercised in that review.

Every step of Phases 1 to 5 is done, including the Step 4.3 MCP Inspector run (results in PLAN.md). The latest tagged release is `cms/v0.2.2`; nothing is deployed. Version `0.2.3` is prepared locally (not pushed, not tagged):

- Public pages no longer load fonts from Google Fonts. `src/project/theme.css` serves DM Sans from the starter's `src/ui/fonts/` and Manrope (variable woff2, latin and latin-ext subsets, OFL) from `src/project/fonts/`, with `src/features/cms/fonts.test.ts` checking that rendered HTML does not reference Google Fonts (reading `src/project/theme.css?raw` inside workerd is currently blocked because the starter's `vitest.config.ts` only includes `src/ui/style.css` in `css.include`).
- Starter merges since `cms/v0.2.2` are on this branch (up to `02e4e47414` / shared UI stage 1, merged via `origin/usecase/cms` at `9cc7ec0950`), with no new database migrations.
- `src/project/release-notes.md` carries the `## 0.2.3` section at the top.

What exists:

- `src/features/cms/content-types/`: the definition contract (`parseDefinition`, `LIMITS`), list, detail, dry run, and activation of compatible changes. The dry run calls `entryConflicts` (entries) and `templateConflicts` (templates). These are circular imports between `server.ts` files, which is safe because they export only functions.
- `src/features/cms/entries/`: `contract.ts` (`parseEntryData`, `parseEntryInput`, `slugify`, `RESERVED_SEGMENTS`), `server.ts` (write rules, `boundSegments` for root slugs of `/*path` types, `referenceErrors`, `insertRevision`), and `http.ts`.
- `src/features/cms/media/`: `contract.ts` (limits, `sniffImage`), `server.ts`, `http.ts`, and `testing.ts` (upload helpers for tests).
- `src/features/cms/templates/`: `contract.ts` (catalog, `checkLayout`, `bindable`, `safeUrl`, `PATTERN`), `server.ts` (revisions, bindings, `resolvePath`, `previewTemplate`, `PublicData`), `render.tsx`, `TemplatePage.tsx`, `routes.ts` (file-route conflicts, Worker side), and `http.ts`. The public fallback `routes/public/[...path].tsx` serves bindings only (and answers `HEAD` as well as `GET`).
- `src/features/cms/migrations/`: `contract.ts` (document parser, `CONVERTERS`, `planMigration`, `transform`, `renameBindings`, `MIGRATION_LIMITS`), `server.ts` (drafts, `prepare` for the dry run, `activateMigration`), and `http.ts`. Activation needs the dry run's token.
- `src/features/cms/builtin.ts`: the built-in `kategori`, `artikel`, and `halaman` types, their templates, and the bindings `/`, `/posts/:slug`, and `/*path`, seeded by `cms_0008_builtin_types`. The legacy features are gone (`cms_0009_drop_legacy`).
- `src/features/cms/tools.ts`: the MCP tools, all `access: 'admin'`. The write tools are `cms.entries_create`, `cms.entries_save_draft`, `cms.templates_save_draft`, and `cms.migrations_save_draft`; `tools.test.ts` pins that list.
- `src/features/cms/admin/{types,entries,media,templates,migrations}/` and `admin/Dashboard.tsx`: the admin. It must stay under `features/cms/admin/`, because Tailwind scans only `features/*/admin/**` (`src/ui/style.css`, a file from `main`).
- CMS migrations: `cms_0001` to `cms_0003` (legacy, kept), `cms_0004_content_types` to `cms_0007_templates`, `cms_0008_builtin_types`, `cms_0009_drop_legacy`, `cms_0010_migrations`, and `cms_0011_entry_revision_migrate`. No new migrations were added in `0.2.3`.
- Public styles and fonts: `src/project/theme.css` (self-hosted DM Sans reused from `src/ui/fonts/` and Manrope from `src/project/fonts/`), `src/project/cms-templates.css`, linked from `src/project/head.tsx`. R2 binding `MEDIA` (bucket `ruang-cms-media`), typed in `src/project/env.d.ts`.
- Release metadata: `src/project/installer.json` (`Ruang`, unchanged) and `src/project/release-notes.md` (`## 0.2.3` on top).
- CMS writes that touch several rows run inside `storage.transactionSync` (`atomic` in `plugin.ts`).
- Tests: `src/features/cms/{content-types,entries,media,templates,builtin,tools,migrations,upgrade,fonts}.test.ts`. Test types must not use the built-in IDs.
- [RECOVERY.md](RECOVERY.md): SQL and R2 backup, restore, and the `/api/admin/media/check` verification.

## Resume here

0. Start PLAN step 6.1 when the user says so.
1. Review the local commits preparing `0.2.3`, push `usecase/cms`, and tag `cms/v0.2.3` only when ready to release.
2. Deploy or install the release only when asked.

## Useful context

- Local dev: the `admin` account exists in `.wrangler/state`. Do not reset `.wrangler/state`. Local data holds a `produk` type, entries, two images, a `produk-detail` template on `/katalog/:slug`, built-in content, two activated migrations, and the Inspector's draft article (MCP switched off).
- The entry editor is at `/admin/types/<type>/entries/<id>` (`entryPath` in `admin/entries/shared.tsx`), so the sidebar and breadcrumb pick the type's nav entry; a URL whose type does not match the entry shows the 404 page.
- Field errors come back as `{ error, fields }` with status 400. A stale write returns 409 with `current`. A blocked delete returns 409 with `blocked: { children, references }`. A migration activation that fails returns 409 with `dryRun`.
- The RPC stub type flattens some result unions (for example `ActivateMigration`). The route casts to the server's declared type.
- `src/features/cms/plugin.ts` owns CMS migrations and RPC declarations. Do not change applied migration names, and do not edit `builtin.ts` values to change a database (the seed has run).
- Ruang keeps content and templates in SQLite and uses R2 only for media bytes.
- Tool errors carry only a code and a message, so field errors and conflicts are spelled out in the message.
- The consent page lists the CMS access in `consent` from `tools.ts` (starter contract `ToolConsent`), shown to admins only because every CMS tool is admin-only.
- Tool schemas describe nullable fields with `anyOf` (`nullable()` in `tools.ts`), not type arrays: the MCP Inspector flags type arrays as not portable.
- MCP Inspector runs: see `docs/mcp/HANDOFF.md` ("Running the Inspector").
