# Ruang CMS handoff

Updated: 2027-01-02  
Branch: `usecase/cms`

## Where the work stands

[SPEC.md](SPEC.md) holds the approved direction; [PLAN.md](PLAN.md) tracks step status. The audience is the non-technical site owner (SPEC §7, PLAN Phases 6 to 11). The review artifact: https://claude.ai/artifact/UXjEf1S5txH3rfEwcAkeBr.

**Released:** `cms/v0.3.0` at `4c9f12e894` (Phase 6), `cms/v0.4.0` at `8c04d984b7` (Phase 7), and `cms/v0.5.0` at `c2c8c45c4c` (Phase 8, the site without code; the orchestrator pushed it and watches the Release workflow). Do not move or delete tags. The orchestrator pushes and tags.

**Phase 9 (content types without JSON), step 9.1: the prototype is built and waits for the user's review** (approved to start 2027-01-02). It is one local commit, not pushed, documents only. The step is not ticked. Nothing else of Phase 9 may be built before the review.

The prototypes are in `docs/cms/prototypes/` (`python3 -m http.server --directory docs/cms/prototypes 5196`, open `index.html`; port 5197 may be in use by the orchestrator for the user). The type editor is `owner-types.html` (list, ready examples), `owner-type.html` with `assets/owner-type.js` (form, preview, summary before saving, delete), and `assets/owner-types.js` (kinds, generated entry form, what a change does to entries). Types made there live in `localStorage` and show in the other owner screens, including standard list and detail pages. Checked at 1280 and 360 px: no console errors, no outside requests, no sideways scroll.

## Next

The user reviews the prototype; then record the answers in SPEC §7.6 and start step 9.2 (PLAN).

**Proposed in the prototype:** "Jenis konten" last in the "Konten" sidebar group (also with advanced mode off), plus "Atur isiannya" on each content list; group order Konten, Tampilan situs, Kelola (Pengaturan first), Mode lanjutan; the advanced "Tipe konten" renamed "Impor & ekspor jenis"; group, repeater, and gallery left out until 10.1.

**Questions for the user (recommendation first):**

1. Do the standard pages follow the fields? Yes, Ruang remakes them on each save while nobody edited the template in advanced mode.
2. Are built-in types protected? Yes: new fields and new labels only; no deleting the type or its original fields, no change of kind or "wajib".
3. Deleting a type with pages? Its standard pages and addresses go with it; a menu or home page that shows its list blocks.
4. Is a new field shown on the site? Yes by default when the type has pages (the contract defaults to private).
5. Someone else changed the same type? No saving over (unlike entries, decision 13): load the latest and redo.

**Where SPEC §7.6 and the contracts do not fit the screens** (settle before 9.2):

- The definition has no help text, no "show only when", and no singular name for buttons ("Tambah anggota tim"). Page address and "has pages" are route bindings and templates, not the definition.
- "A type without entries, routes, or incoming relations can be deleted": a type with standard pages always has routes, and simple mode cannot remove them.
- Templates hold fixed labels and a fixed field list, so a new or renamed field does not reach the site by itself. A boolean shows only as a fixed badge, and nothing says an integer is rupiah (the page prints "85.000").
- A value hidden by "show only when" must be left out by the public data; a template `when` cannot express the condition. The prototype keeps the value, does not require it, and does not show it.
- IDs are fixed, so renaming a field is only a label change and needs no migration (CMS-24).
- One migration changes at most 200 entries: above that, an owner cannot delete or convert a field.
- Changing a whole type's address needs redirects that step 8.5 (renamed pages) does not make.
- A type without pages shows nowhere on the site until blocks (Phase 10).

Rows read per public page that is not cached, Durable Object warm, before and after Phase 8 (30 articles with category and image): `/` 62 → 66, article 17 → 19, page 17 → 19, sub-page 20 → 24, 404 8 → 10. The first view after a write reads about 10 more. A category with 1,000 articles reads about 3,100 rows on the first view after a write, then about 125; a sitemap of 1,000 entries under 3,100, then none.

## What exists

- `src/features/cms/content-types/`: the definition contract (`parseDefinition`, `LIMITS`), list, detail, dry run, and activation of compatible changes. The dry run calls `entryConflicts` (entries) and `templateConflicts` (templates). These are circular imports between `server.ts` files, which is safe because they export only functions.
- `src/features/cms/entries/`: `contract.ts`, `server.ts` (write rules, slugs, `referenceErrors`, `insertRevision`), `http.ts`, and `references.ts`, which owns the `cms_references` table: which media and entries each draft and published revision uses. **Every write that changes a revision, the published pointer, or a reference field's type or `public` flag calls `indexEntry` or `indexType`** (`references.test.ts` compares the table with the revisions).
- `src/features/cms/media/`: `contract.ts`, `server.ts` (the library page reads its total from `cms_media_total`, kept by triggers), `http.ts` (`304` on `If-None-Match`), and `testing.ts`.
- `src/features/cms/templates/`: `contract.ts` (catalog, `checkLayout`, `bindable`, `safeUrl`, `PATTERN`, `firstSegment`), `server.ts` (revisions, bindings, `coveredPage`, `resolvePath`, `previewTemplate`, `PublicData`), `render.tsx`, `TemplatePage.tsx`, `routes.ts` (file-route conflicts), and `http.ts`.
- `src/features/cms/site/`: menus and the home page (`cms_site`, `cms_0016_site`; no row means the site shows what it showed before). `server.ts` resolves the public frame and keeps it in memory keyed by the cached public settings, which every write drops. `cmsResolvePath` returns the menus with the page (`RenderInput.site`); `frame.ts` hands them to `src/project/public.tsx`. Screens: `admin/site/`, with a server-drawn preview (`POST /api/admin/site/preview`, no write, scripts stripped, sandboxed frame).
- Appearance: `site/look.ts` (fonts, colors, contrast, zones, field rules), hidden `cms.*` settings saved together by `cmsSaveLook` from `admin/site/LookEditor.tsx`; the site name is `site.title`, the logo the `brand` plugin's. `cms.timeZone` is on Pengaturan and decides publication days (`dayOf`) and history times.
- SEO: `seo` per revision (`entries/contract.ts` `Seo`; `cms_0017_seo`; a save that leaves it out keeps it; the share image is a media reference under `_seo`). `RenderInput.head` → `frame.ts` → `src/project/head.tsx`; the fallback text is `site/describe.ts`. `routes/public/{sitemap.xml,feed.xml,robots.txt}.tsx` with `site/listing.ts` and `pages/document.ts`. The editor card is `admin/entries/SearchCard.tsx`.
- List pages: `?halaman=N` (the fallback route refuses anything but a page number and keys its cache by path and page only); `resolvePath` returns null past the end; the pager is `RenderInput.pager`. Relation archives are template lists `related.<type>.<field>` (`archivesOf` in `templates/contract.ts`; `checkLayout` therefore takes every active definition; schema migrations rename them with `renameBindings`). `category-pages.ts` is the seed of `cms_0018_category_pages`.
- Redirects: `site/redirects.ts` and `cms_redirects` (path to entry). Every write that moves a published address or takes it off the site goes through `keepOldAddresses`.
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
- CMS migrations: `cms_0001` to `cms_0003` (legacy), `cms_0004` to `cms_0011` (types, entries, media, templates, built-ins, drop legacy, migration drafts), `cms_0012_publication_date`, `cms_0013_references`, `cms_0014_media_library`, `cms_0015_text_images`, `cms_0016_site`, `cms_0017_seo`, `cms_0018_category_pages`, `cms_0019_redirects`.
- Public styles and fonts: `src/project/theme.css` and `src/project/cms-templates.css`, linked from `src/project/head.tsx`. R2 binding `MEDIA` (bucket `ruang-cms-media`), typed in `src/project/env.d.ts`.
- Release metadata: `src/project/installer.json` and `src/project/release-notes.md`.
- Tests: `src/features/cms/*.test.ts`. `upgrade.test.ts` rewinds to the 0.2.1 and 0.2.3 schemas: a new migration adds its undo to the 0.2.3 `rewind`. Test types must not use the built-in IDs.
- [RECOVERY.md](RECOVERY.md): SQL and R2 backup, restore, and the `/api/admin/media/check` verification.

## Good to know

- The full suite is faster as two concurrent shards with the same total workers: `bun run test --shard=1/2 --maxWorkers=1 --testTimeout=20000 --hookTimeout=30000` and `--shard=2/2` (95 s against 143 s on a busy machine).
- Publication date: `cms_entries.first_published_at` is what the API, MCP, templates, and list order call `published_at`/`publishedAt`. The column `published_at` is when the live revision was published (a table CHECK needs it).
- Row targets (1,000 articles, 1,000 images, uncached): `/` 71, one image 2, a library page 83. They hold for the default cases. A list ordered by `title` reads every entry of the type; a library search, a sort by name or size, and deep pages read the whole library; an image shared by many entries costs the library page one or two rows per use.
- A cached page still costs the starter's `publicSettings` call (no rows). A CMS write clears the cache only in its own isolate; others serve the old page for at most 60 seconds.
- Local dev: the `admin` account exists in `.wrangler/state`. Do not reset `.wrangler/state`. Local data holds a `produk` type, entries, two images, `/katalog` and `/katalog/:slug`, built-in content, two activated migrations, and the Inspector's draft article (MCP switched off). It is now at `cms_0019`, with text, table, and image edits in article 5 from the browser checks, and saved menu, home, and appearance rows equal to the defaults. "Mode lanjutan" was found on during the Phase 8 checks (not turned on by the build session) and left on; the orchestrator said to leave it. The dev server's port varies (5175, later 5174): check which one serves this worktree.
- The entry editor is at `/admin/types/<type>/entries/<id>` (`entryPath` in `admin/entries/shared.tsx`); a URL whose type does not match the entry shows the 404 page.
- The starter's `request()` refetches every mounted query after a write, so deleting an entry logs two harmless 404s from the editor that is closing.
- Field errors come back as `{ error, fields }` with status 400. A stale write returns 409 with `current`. A blocked delete returns 409 with `blocked: { children, references }`. A migration activation that fails returns 409 with `dryRun`.
- The RPC stub type flattens some result unions (for example `ActivateMigration`). The route casts to the server's declared type.
- Do not change applied migration names, and do not edit `builtin.ts` values to change a database (the seed has run).
- Tool errors carry only a code and a message, so field errors and conflicts are spelled out in the message. Tool schemas describe nullable fields with `anyOf`, not type arrays.
- The consent page lists the CMS access in `consent` from `tools.ts`, shown to admins only.
- MCP Inspector runs: see `docs/mcp/HANDOFF.md` ("Running the Inspector").
