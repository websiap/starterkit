# Ruang CMS handoff

Updated: 2027-01-02  
Branch: `usecase/cms`

## Where the work stands

[SPEC.md](SPEC.md) holds the approved direction; [PLAN.md](PLAN.md) tracks step status. The interactive prototype in [prototypes/](prototypes/index.html) shows the intended screens (serve the folder, for example `python3 -m http.server`). The review artifact: https://claude.ai/artifact/UXjEf1S5txH3rfEwcAkeBr.

The audience is now the non-technical site owner (SPEC §7, PLAN Phases 6 to 11). **Phase 6 steps 6.1 to 6.4 are built and committed locally, not pushed.** Step 6.5 (page titles) waits for the starter. Nothing of Phases 7 to 11 is built.

At the 6.4 commit: `bun run check` passed, `bun run test --maxWorkers=2 --testTimeout=20000 --hookTimeout=30000` passed (923 passed, 9 skipped), and `bun run init-project --check` passed. The 6.1 to 6.3 commits were checked with the CMS tests only.

Checked in the running app on the old local data (upgraded by the new migrations): `/`, `/katalog`, `/katalog/kopi-gayo-arabika` with its image, `/tentang`, `/admin/media`, a `304` for an image, a refused `/tentang` route, and a downloaded backup that loads into `sqlite3` with the new tables and triggers.

Not checked: a production build or deploy, the Cloudflare edge (caching headers and isolates behave as tested only in local workerd), MCP against the running app, and a backup restore into a Worker.

## Next

PLAN step 6.5, page titles. **First on the starter's `main`:** a title slot for public pages in `src/renderer.tsx`, with the site title as the default. Then `bun run sync-upstream` here and pass `RenderInput.title`. `RenderInput.title` already exists (`templates/server.ts`).

Also open:

1. Version `0.2.3` was prepared before Phase 6 (latest tag: `cms/v0.2.2`; nothing is deployed). Releasing the current head would include migrations `cms_0012` to `cms_0014`, which `src/project/release-notes.md` does not mention. Decide with the user: tag the older commit, or add notes first. Push, tag, and deploy only when asked.

## Decisions waiting on the user

- **Time zone of the publication date.** Templates get the day in WIB (UTC+7), as the starter's `notes` pages do. SPEC does not name a time zone.
- **`/:slug` routes.** A route is refused by its first fixed segment, as SPEC §7.1 says. A root `/:slug` detail route has none, so an entry of its type with the same slug as a page still covers that page.

## What exists

- `src/features/cms/content-types/`: the definition contract (`parseDefinition`, `LIMITS`), list, detail, dry run, and activation of compatible changes. The dry run calls `entryConflicts` (entries) and `templateConflicts` (templates). These are circular imports between `server.ts` files, which is safe because they export only functions.
- `src/features/cms/entries/`: `contract.ts`, `server.ts` (write rules, slugs, `referenceErrors`, `insertRevision`), `http.ts`, and `references.ts`, which owns the `cms_references` table: which media and entries each draft and published revision uses. **Every write that changes a revision, the published pointer, or a reference field's type or `public` flag calls `indexEntry` or `indexType`** (`references.test.ts` compares the table with the revisions).
- `src/features/cms/media/`: `contract.ts`, `server.ts` (the library page reads its total from `cms_media_total`, kept by triggers), `http.ts` (`304` on `If-None-Match`), and `testing.ts`.
- `src/features/cms/templates/`: `contract.ts` (catalog, `checkLayout`, `bindable`, `safeUrl`, `PATTERN`, `firstSegment`), `server.ts` (revisions, bindings, `coveredPage`, `resolvePath`, `previewTemplate`, `PublicData`), `render.tsx`, `TemplatePage.tsx`, `routes.ts` (file-route conflicts), and `http.ts`.
- `src/features/cms/pages/cache.ts`: the isolate cache of anonymous bound pages (60 seconds, 100 pages of at most 100,000 characters). The public fallback `routes/public/[...path].tsx` uses it; signed-in visitors are never served from it. **A new CMS admin write route is wrapped in `changesPages`** (`caching.test.ts` fails otherwise). The plugin's `init` clears it when the Durable Object starts.
- `src/features/cms/migrations/`: `contract.ts`, `server.ts` (drafts, `prepare` for the dry run, `activateMigration`), and `http.ts`. Activation needs the dry run's token.
- `src/features/cms/builtin.ts`: the built-in `kategori`, `artikel`, and `halaman` types, their templates, and the bindings `/`, `/posts/:slug`, and `/*path`, seeded by `cms_0008_builtin_types`.
- `src/features/cms/tools.ts`: the MCP tools, all `access: 'admin'`. The write tools are `cms.entries_create`, `cms.entries_save_draft`, `cms.templates_save_draft`, and `cms.migrations_save_draft`; `tools.test.ts` pins that list.
- `src/features/cms/admin/`: the admin screens. It must stay under `features/cms/admin/`, because Tailwind scans only `features/*/admin/**`.
- CMS migrations: `cms_0001` to `cms_0003` (legacy), `cms_0004` to `cms_0011` (types, entries, media, templates, built-ins, drop legacy, migration drafts), `cms_0012_publication_date`, `cms_0013_references`, `cms_0014_media_library`.
- Public styles and fonts: `src/project/theme.css` and `src/project/cms-templates.css`, linked from `src/project/head.tsx`. R2 binding `MEDIA` (bucket `ruang-cms-media`), typed in `src/project/env.d.ts`.
- Release metadata: `src/project/installer.json` and `src/project/release-notes.md`.
- Tests: `src/features/cms/*.test.ts`. `upgrade.test.ts` rewinds to the 0.2.1 and 0.2.3 schemas: a new migration adds its undo to the 0.2.3 `rewind`. Test types must not use the built-in IDs.
- [RECOVERY.md](RECOVERY.md): SQL and R2 backup, restore, and the `/api/admin/media/check` verification.

## Good to know

- Publication date: `cms_entries.first_published_at` is what the API, MCP, templates, and list order call `published_at`/`publishedAt`. The column `published_at` is when the live revision was published (a table CHECK needs it).
- Row targets (1,000 articles, 1,000 images, uncached): `/` 71, one image 2, a library page 83. They hold for the default cases. A list ordered by `title` reads every entry of the type; a library search, a sort by name or size, and deep pages read the whole library; an image shared by many entries costs the library page one or two rows per use.
- A cached page still costs the starter's `publicSettings` call (no rows). A CMS write clears the cache only in its own isolate; others serve the old page for at most 60 seconds.
- Local dev: the `admin` account exists in `.wrangler/state`. Do not reset `.wrangler/state`. Local data holds a `produk` type, entries, two images, `/katalog` and `/katalog/:slug`, built-in content, two activated migrations, and the Inspector's draft article (MCP switched off). It is now at `cms_0014`.
- The entry editor is at `/admin/types/<type>/entries/<id>` (`entryPath` in `admin/entries/shared.tsx`); a URL whose type does not match the entry shows the 404 page.
- Field errors come back as `{ error, fields }` with status 400. A stale write returns 409 with `current`. A blocked delete returns 409 with `blocked: { children, references }`. A migration activation that fails returns 409 with `dryRun`.
- The RPC stub type flattens some result unions (for example `ActivateMigration`). The route casts to the server's declared type.
- Do not change applied migration names, and do not edit `builtin.ts` values to change a database (the seed has run).
- Tool errors carry only a code and a message, so field errors and conflicts are spelled out in the message. Tool schemas describe nullable fields with `anyOf`, not type arrays.
- The consent page lists the CMS access in `consent` from `tools.ts`, shown to admins only.
- MCP Inspector runs: see `docs/mcp/HANDOFF.md` ("Running the Inspector").
