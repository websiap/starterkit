# Ruang CMS handoff

Updated: 2027-01-02  
Branch: `usecase/cms`

## Where the work stands

[SPEC.md](SPEC.md) holds the approved direction; [PLAN.md](PLAN.md) tracks step status. The audience is the non-technical site owner (SPEC §7, PLAN Phases 6 to 11). The review artifact: https://claude.ai/artifact/UXjEf1S5txH3rfEwcAkeBr.

**Released:** `cms/v0.3.0` at `4c9f12e894` (Phase 6), `cms/v0.4.0` at `8c04d984b7` (Phase 7), `cms/v0.5.0` at `c2c8c45c4c` (Phase 8), and `cms/v0.6.0` at `63576ddb9e` (Phase 9, content types without JSON; pushed by the orchestrator, CI and the Release workflow green, three files uploaded). Do not move or delete tags. The orchestrator pushes and tags. The trial on a real Cloudflare site is still to come.

**Phase 10 (blocks):** step 10.1 is built and **waits for the user’s review**: the prototypes (index.html lists what to open) and the proposals in SPEC §7.4, all marked as not confirmed. Documents only; `src/` is as released. Committed locally, not pushed.

The last code checks are those of 0.6.0: 1,196 tests passed, 9 skipped; `bun run check`, `init-project --check`, and the build passed. Not rerun for this documents-only step.

The orchestrator accepted two edge cases of the one-row type redirect (an old address with the slug of a newer entry leads to that entry; another type that takes an old address ends the redirect under it) and will mention them to the user.

## Next

Wait for the review of 10.1. Record the answers in SPEC §7.4, tick 10.1, then PLAN 10.2. Do not start it without a task.

Rows read per public page that is not cached, Durable Object warm, before and after Phase 8 (30 articles with category and image): `/` 62 → 66, article 17 → 19, page 17 → 19, sub-page 20 → 24, 404 8 → 10. Phase 9 adds none on the same data; each further type with pages adds about 6 rows to every uncached page (all routes are read). The first view after a write reads about 10 more. A category with 1,000 articles reads about 3,100 rows on the first view after a write, then about 125; a sitemap of 1,000 entries under 3,100, then none.

## What exists

- `src/features/cms/content-types/`: the definition contract (`parseDefinition`, `LIMITS`), list, detail, dry run, and activation of compatible changes. The dry run calls `entryConflicts` (entries) and `templateConflicts` (templates). These are circular imports between `server.ts` files, which is safe because they export only functions.
- A save from the type form is refused unless its token matches the definition, the data, and the wanted pages of the summary, and `values` may fill only what the summary asked (`prepare(..., answersOnly)`; migration documents from the advanced screens and MCP may still set any value).
- The type form (9.2): `content-types/form.ts` (shared: kinds, names from labels, examples, summary shapes), `content-types/form-server.ts` (summary and one-write save through the §1 dry run and activation), `routes/api/admin/type-editor/`, and the screens `admin/types/{TypeHome,TypeForm,FieldCard}.tsx` with the pure draft model `draft.ts`. `/admin/types` is now the advanced import screen. Conversions (9.3): `changeFor` in `form-server.ts` composes the migration document and `migrations/server.ts` `prepare`/`activatePrepared` run it; `admin/types/SaveDialog.tsx` shows the effects and questions. A preview must never return the prepared writes over RPC (32 MiB limit): `previewType` strips them. Pages (9.4): `templates/standard.ts` (pure generator), `templates/type-pages.ts` (plan and apply), `standard-pages.ts` (`cms_0020`: tables `cms_standard_templates`, `cms_page_redirects`). Deleting (9.5): `content-types/remove.ts`, `deleteTemplate`, `deleteMigration`, and `admin/types/DeleteButton.tsx`.
- `src/features/cms/entries/`: `contract.ts`, `server.ts` (write rules, slugs, `referenceErrors`, `insertRevision`), `http.ts`, and `references.ts`, which owns the `cms_references` table: which media and entries each draft and published revision uses. **Every write that changes a revision, the published pointer, or a reference field's type or `public` flag calls `indexEntry` or `indexType`** (`references.test.ts` compares the table with the revisions).
- `src/features/cms/media/`: `contract.ts`, `server.ts` (the library page reads its total from `cms_media_total`, kept by triggers), `http.ts` (`304` on `If-None-Match`), and `testing.ts`.
- `src/features/cms/templates/`: `contract.ts` (catalog, `checkLayout`, `bindable`, `safeUrl`, `PATTERN`, `firstSegment`), `server.ts` (revisions, bindings, `coveredPage`, `resolvePath`, `previewTemplate`, `PublicData`), `render.tsx`, `TemplatePage.tsx`, `routes.ts` (file-route conflicts), and `http.ts`.
- `src/features/cms/site/`: menus and the home page (`cms_site`, `cms_0016_site`; no row means the site shows what it showed before). `server.ts` resolves the public frame and keeps it in memory keyed by the cached public settings, which every write drops. `cmsResolvePath` returns the menus with the page (`RenderInput.site`); `frame.ts` hands them to `src/project/public.tsx`. Screens: `admin/site/`, with a server-drawn preview (`POST /api/admin/site/preview`, no write, scripts stripped, sandboxed frame).
- Appearance: `site/look.ts` (fonts, colors, contrast, zones, field rules), hidden `cms.*` settings saved together by `cmsSaveLook` from `admin/site/LookEditor.tsx`; the site name is `site.title`, the logo the `brand` plugin's. `cms.timeZone` is on Pengaturan and decides publication days (`dayOf`) and history times.
- SEO: `seo` per revision (`entries/contract.ts` `Seo`; `cms_0017_seo`; a save that leaves it out keeps it; the share image is a media reference under `_seo`). `RenderInput.head` → `frame.ts` → `src/project/head.tsx`; the fallback text is `site/describe.ts`. `routes/public/{sitemap.xml,feed.xml,robots.txt}.tsx` with `site/listing.ts` and `pages/document.ts`. The editor card is `admin/entries/SearchCard.tsx`.
- List pages: `?halaman=N` (the fallback route refuses anything but a page number and keys its cache by path and page only); `resolvePath` returns null past the end; the pager is `RenderInput.pager`. Relation archives are template lists `related.<type>.<field>` (`archivesOf` in `templates/contract.ts`; `checkLayout` therefore takes every active definition; schema migrations rename them with `renameBindings`). `category-pages.ts` is the seed of `cms_0018_category_pages`.
- Redirects: `site/redirects.ts` and `cms_redirects` (path to entry). Every write that moves a published address or takes it off the site goes through `keepOldAddresses`. A type that changes address writes one row in `cms_page_redirects` instead (`keepOldTypeAddresses`): a path under an old address is looked for among the type's pages of now, so the cost does not grow with the entries (7 rows written at 5,000 entries, against 10,000 to 15,000 with a row each).
- Page titles: `RenderInput.title` (entry title, or the type's label for a list; null on `/`) is set as the starter's `pageTitle` by the public fallback and the template preview.
- `src/features/cms/pages/cache.ts`: the isolate cache of anonymous bound pages (60 seconds, 100 pages of at most 100,000 characters). The public fallback `routes/public/[...path].tsx` uses it; signed-in visitors are never served from it. **A new CMS admin write route is wrapped in `changesPages`** (`caching.test.ts` fails otherwise). The plugin's `init` clears it when the Durable Object starts.
- `src/features/cms/migrations/`: `contract.ts`, `server.ts` (drafts, `prepare` for the dry run, `activateMigration`), and `http.ts`. Activation needs the dry run's token.
- `src/features/cms/builtin.ts`: the built-in `kategori`, `artikel`, and `halaman` types, their templates, and the bindings `/`, `/posts/:slug`, and `/*path`, seeded by `cms_0008_builtin_types`.
- `src/features/cms/tools.ts`: the MCP tools, all `access: 'admin'`. The write tools are `cms.entries_create`, `cms.entries_save_draft`, `cms.templates_save_draft`, and `cms.migrations_save_draft`; `tools.test.ts` pins that list.
- `src/features/cms/admin/`: the admin screens. It must stay under `features/cms/admin/`, because Tailwind scans only `features/*/admin/**`.
- `src/features/cms/markdown/`: `render.ts` (the one renderer; `![alt](/media/ID)` is the only image), `schema.ts` and `document.ts` (the visual editor's document and serializer). A text the editor cannot reproduce opens as plain Markdown, and saving without an edit never changes the stored text. The editor (`admin/entries/MarkdownEditor.tsx`) is loaded lazily.
- "Terbitkan" is `cmsSaveAndPublishEntry` / `cmsCreateAndPublishEntry`; "Pratinjau" is `routes/api/admin/entries/[id]/preview.ts`; "Lihat di situs" asks `.../[id]/address`.
- The owner's messages name content by title and labels, never by number (`entries/names.ts` in the Durable Object, `admin/labels.ts` on the screens; `owner-messages.test.ts`). A new message follows this. Numbers stay in API data, MCP messages (`clash`), and advanced mode.
- The sidebar: `client.ts` builds `nav` from `admin/sidebar.ts`, which `admin/NavSync.tsx` (a top bar component that draws nothing) fills from `/api/admin/types` and the `cms.advanced` setting (`settings.ts`). `useAdvanced()` gates technical words.
- CMS migrations: `cms_0001` to `cms_0003` (legacy), `cms_0004` to `cms_0011` (types, entries, media, templates, built-ins, drop legacy, migration drafts), `cms_0012_publication_date`, `cms_0013_references`, `cms_0014_media_library`, `cms_0015_text_images`, `cms_0016_site`, `cms_0017_seo`, `cms_0018_category_pages`, `cms_0019_redirects`, `cms_0020_standard_pages`.
- Public styles and fonts: `src/project/theme.css` and `src/project/cms-templates.css`, linked from `src/project/head.tsx`. R2 binding `MEDIA` (bucket `ruang-cms-media`), typed in `src/project/env.d.ts`.
- Release metadata: `src/project/installer.json` and `src/project/release-notes.md`.
- Tests: `src/features/cms/*.test.ts`. `upgrade.test.ts` rewinds to the 0.2.1 and 0.2.3 schemas: a new migration adds its undo to the 0.2.3 `rewind`. Test types must not use the built-in IDs.
- [RECOVERY.md](RECOVERY.md): SQL and R2 backup, restore, and the `/api/admin/media/check` verification.

## Good to know

- Restore: the starter has no restore into a live Worker. A backup `.sql` is loaded into an empty database (`sqlite3`, or a second Durable Object as the tests do); the next start runs the migrations added since. `backup-restore.test.ts` proves it for every CMS table (it fails when a new `cms_` table is not filled in its `seed`), and a backup made by `cms/v0.5.0` code was loaded once by hand on 2027-01-02: same pages, `cms_0020` applied. Media bytes are not in it (RECOVERY.md).
- The full suite is faster as two concurrent shards with the same total workers: `bun run test --shard=1/2 --maxWorkers=1 --testTimeout=20000 --hookTimeout=30000` and `--shard=2/2` (95 s against 143 s on a busy machine).
- Publication date: `cms_entries.first_published_at` is what the API, MCP, templates, and list order call `published_at`/`publishedAt`. The column `published_at` is when the live revision was published (a table CHECK needs it).
- Row targets (1,000 articles, 1,000 images, uncached): `/` 71, one image 2, a library page 83. They hold for the default cases. A list ordered by `title` reads every entry of the type; a library search, a sort by name or size, and deep pages read the whole library; an image shared by many entries costs the library page one or two rows per use.
- A cached page still costs the starter's `publicSettings` call (no rows). A CMS write clears the cache only in its own isolate; others serve the old page for at most 60 seconds.
- Prototypes: `python`-served on port 5197 from `docs/cms/prototypes/` (run by the orchestrator: leave it). It sends no cache headers, so a browser may keep old assets: reload without cache after an edit. Their data is in `localStorage` (version 3; an older copy is replaced once).
- No skill was approved for Phase 10 work: ask the user before invoking one.
- Local dev: the `admin` account exists in `.wrangler/state`. Do not reset `.wrangler/state`. Local data holds a `produk` type, entries, two images, `/katalog` and `/katalog/:slug`, built-in content, two activated migrations, and the Inspector's draft article (MCP switched off). It is now at `cms_0020` (the Phase 9 browser checks made and removed a type "Layanan"), with text, table, and image edits in article 5 from the browser checks, and saved menu, home, and appearance rows equal to the defaults. "Mode lanjutan" was found on during the Phase 8 checks (not turned on by the build session) and left on; the orchestrator said to leave it. The dev server's port varies (5175, later 5174): check which one serves this worktree.
- The entry editor is at `/admin/types/<type>/entries/<id>` (`entryPath` in `admin/entries/shared.tsx`); a URL whose type does not match the entry shows the 404 page.
- The starter's `request()` refetches every mounted query after a write, so deleting an entry logs two harmless 404s from the editor that is closing.
- Field errors come back as `{ error, fields }` with status 400. A stale write returns 409 with `current`. A blocked delete returns 409 with `blocked: { children, references }`. A migration activation that fails returns 409 with `dryRun`.
- The RPC stub type flattens some result unions (for example `ActivateMigration`). The route casts to the server's declared type.
- Do not change applied migration names, and do not edit `builtin.ts` values to change a database (the seed has run).
- Tool errors carry only a code and a message, so field errors and conflicts are spelled out in the message. Tool schemas describe nullable fields with `anyOf`, not type arrays.
- The consent page lists the CMS access in `consent` from `tools.ts`, shown to admins only.
- MCP Inspector runs: see `docs/mcp/HANDOFF.md` ("Running the Inspector").
