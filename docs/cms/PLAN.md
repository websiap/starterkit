# Ruang CMS implementation plan

Status: Phases 1 to 9 done; latest release 0.6.0 (`cms/v0.6.0` at `63576ddb9e`). Phase 10: 10.1 approved (2027-01-02); release A (10.2 to 10.7) built, reviewed, corrected, and prepared as 0.7.0, not tagged.

Behavior contract: [SPEC.md](SPEC.md). Resume work from [HANDOFF.md](HANDOFF.md). Each phase ends with a working feature. Keep the old CMS live until Phase 3.

## Phase 1: Generate the admin from a JSON definition

- [x] **1.1 Define and activate content types.** Add the file contract under `src/features/cms/`. Add append-only migrations for definitions and schema revisions. Implement admin import, dry run, activation with the expected schema version, and export. Validate `hierarchical` and relation `onDelete`. Reject changes that need an explicit migration. Add route files under `routes/api/admin/`.
  Done: `content-types/` (contract, server), migration `cms_0004_content_types`, and `/api/admin/types` (list, `dry-run`, activate, `:id`, `:id/export`). No entries or templates exist yet, so the dry run reports changes and has no data conflicts: Step 1.2 adds the entry checks (and the 256 KB revision limit), Step 2.2 the published binding checks, both in `dryRunContentType`.
- [x] **1.2 Store entries and publish revisions.** Add fixed SQLite tables for entry identity and revisions. Implement draft save, publish, unpublish, restore, delete, and conflict reporting. Enforce slug scope and reserved segments, parent and cycle checks, and relation `onDelete` rules in the same write. Put compatibility checks and writes in the Durable Object. Keep public lookups separate from draft lookups.
  Done: `entries/` (contract, server, http), migration `cms_0005_entries`, `/api/admin/types/:id/entries` (list, create) and `/api/admin/entries/:id` (get, save, delete with `?expectedRevision`, `publish`, `unpublish`, `restore`). The content type dry run now reports entry conflicts. CMS writes run in `storage.transactionSync`. `findPublishedEntry` is the public lookup for Phase 2. Image values are rejected until Step 1.3 adds the media table and its reference check.
- [x] **1.3 Build generic admin routes.** Add a content-type list, paginated entry list, and a generated form. Reuse the starter's form and table components. Add the base controls, slug and parent controls, a relation picker, and an image picker backed by an admin media library. Add the R2 binding to `wrangler.jsonc` and its type to `src/project/env.d.ts`, and check that `bun run deploy` creates the bucket. Serve public media only when a published revision references it.
  Done: `/admin/types` (list, import dialog with dry run and activation, export), `/admin/types/:id` (entry list), `/admin/types/:id/new` and `/admin/entries/:id` (generated editor with entry and image pickers, publish, unpublish, restore, delete, conflicts), `/admin/media` (library). Components live under `src/features/cms/admin/`, because Tailwind scans only `features/*/admin/**`. Media: `cms_0006_media`, `/api/admin/media` (upload, list, detail, delete, `file`), and public `/media/:id`. `bun run deploy` reads the bucket from `r2_buckets`.
- [x] **1.4 Exercise the product example.** Import `produk` through the admin. Create an entry with a photo, publish it, and save a later draft. Make sure that unauthorized users cannot open the admin or preview. Show field errors, a slug conflict, and a stale-revision conflict without losing editor input. Write and exercise the SQL and R2 recovery procedure.
  Done: the flow ran in the browser on the dev server (import, field errors, photo upload, publish, later draft, stale save that keeps the input). [RECOVERY.md](RECOVERY.md) and `GET /api/admin/media/check`, exercised in `media.test.ts`.

**Exit:** CMS-01 through CMS-04 and CMS-09 pass for the generic model. Article, category, and page routes still use the old model.

## Phase 2: Render published templates in Hono

- [x] **2.1 Define the template contract and renderer.** Implement the node catalog, typed bindings, bounded repeat and presence rules, and safe URL rules. Make sure that each binding matches a field and that the renderer only receives approved public data.
  Done: `templates/contract.ts` (catalog, `checkLayout`, `safeUrl`), `templates/render.tsx` (markdown-it without HTML or images). Decisions in SPEC §3, "Template contract".
- [x] **2.2 Add versioned templates and route bindings.** Store template drafts and published revisions in SQLite. Add an admin import, preview, publish, and restore flow. Keep preview behind admin authorization. Place explicit list and detail route bindings in the CMS plugin. Reject route conflicts before activation.
  Done: migration `cms_0007_templates`, `templates/server.ts`, admin routes under `api/admin/{templates,bindings}`, the admin page `/admin/templates` (list, route bindings, editor with preview iframe). File-route conflicts are checked in the Worker (`templates/routes.ts`).
- [x] **2.3 Exercise a catalog and detail page.** Publish a product list and a detail view. Change the layout without changing the schema or entry. Preview the draft, publish it, then restore the previous template. Add coverage for stale data, missing optional fields, invalid bindings, and private data.
  Done: `templates.test.ts`, and the same flow in the browser on the dev server (errors, preview, publish, restore, a binding refused for `/posts/:slug`).

**Exit:** CMS-05 and CMS-06 pass. Public requests never read draft templates or entries. The product list uses a bounded server query, not per-node database reads.

## Phase 3: Replace the legacy feature

Ruang CMS has no production data, so this phase replaces the legacy feature without moving data (SPEC §5).

- [x] **3.1 Add the built-in types.** Define the article, category, and page types, their templates, and the bindings for `/`, `/posts/:slug`, and page paths. Seed them through an append-only migration so that fresh and upgraded databases both get them. Keep the page tree rule that a draft ancestor hides its descendants.
  Done: `builtin.ts` and `cms_0008_builtin_types`. Root slugs of a `/*path` type cannot take another binding's first segment.
- [x] **3.2 Remove the legacy feature.** Remove the legacy public routes, admin pages, RPC methods, and their tests. Keep `cms_0001_posts`, `cms_0002_categories`, and `cms_0003_pages` in the code, and drop their tables in a new migration. Reset or seed local development data again.
  Done: `cms_0009_drop_legacy`; the admin nav links the built-in types, and the dashboard reads the generic API. Local data was upgraded by the migrations, not reset.
- [x] **3.3 Exercise the built-in types.** On a fresh installation, publish an article with a category and a page tree. Cover drafts, a draft ancestor, deleting a category, and deleting a page with children.
  Done: `builtin.test.ts`, and a browser check on the dev server (`/`, `/posts/:slug`, `/tentang/tim`, the dashboard).

**Exit:** CMS-07 passes. No legacy table, route, or RPC method remains.

## Phase 4: Add MCP tools for drafts

- [x] **4.1 Add read tools.** Create `src/features/cms/tools.ts`, following `src/features/notes/tools.ts`. Add `read` tools with `access: 'admin'` for content types, entries, templates, and route bindings, plus the content type dry run. Build the input and output schemas from the CMS `contract.ts` limits. Do not add a CMS credential or token table, and do not copy the shared WebSiap CMS transfer secret model.
  Done: `tools.ts` (`cms.types_list`, `cms.types_get`, `cms.types_dry_run`, `cms.entries_list`, `cms.entries_get`, `cms.templates_list`, `cms.templates_get`, `cms.bindings_list`).
- [x] **4.2 Add draft tools.** Add `write` tools that save an entry draft and a template draft. They call the same RPC methods and parsers as the admin routes and require `expectedRevision`. Do not declare tools for publishing, unpublishing, restoring, deleting, schema activation, bindings, media, accounts, or settings.
  Done: `cms.entries_create` (a new draft), `cms.entries_save_draft`, and `cms.templates_save_draft`. Errors carry the field or layout messages; a stale revision answers `conflict` with the latest revision number.
- [x] **4.3 Exercise the permission boundary.** Write tool tests next to the plugin (`callTool` with a real session). Check that a draft saved through MCP leaves the live site unchanged, that a read-only grant cannot save, that a member sees no CMS tools, that a stale `expectedRevision` returns a conflict, and that a revoked connection fails. Try the flow once with the local MCP Inspector.
  Done: `tools.test.ts`, with real grants, the real `/mcp` endpoint (`tools/list` for an admin and a member), and `mcpRevokeConnection`. MCP Inspector 2.16.0 run (2026-11-29, against `bun run dev`, driven with Playwright): OAuth consent, `initialize` and `tools/list` (protocol 2025-11-25, all 16 `cms.*` tools), `cms.types_list`, then `cms.entries_create`, which made a draft article that the admin shows as a draft while its public URL still answers 404. After "Cabut akses" on `/app/mcp`, the Inspector's next call went back to the consent page. Two findings: the Inspector warned about schema portability for type arrays (`["integer", "null"]`), so nullable fields now use `anyOf`; and the consent page's scope text (`SCOPE_TEXT` in `src/features/mcp/consent.tsx`, a file from `main`) only mentioned notes, so it did not describe CMS access. Fixed on `main` (plugins export `consent` words from `tools.ts`), and `cms/tools.ts` now describes its reads and draft saves to admins.

**Exit:** CMS-08 passes. Publishing and schema activation still happen only in the browser admin. Entry tools need Phase 1, and template tools need Phase 2.

## Phase 5: Migrate schemas with existing data

- [x] **5.1 Define the migration contract.** Add append-only tables for migration drafts. Implement the operations, the converter list, per-entry values, and the limit on entries per migration. Implement the dry run with values before and after.
  Done: migrations `cms_0010_migrations` and `cms_0011_entry_revision_migrate`, `migrations/contract.ts` (converters, `planMigration`, `transform`), and the dry run in `migrations/server.ts`. Limits and converters in SPEC §1, "Migration contract".
- [x] **5.2 Activate migrations.** Activate with the migration draft revision and the expected schema version. Repeat the dry run inside the write. Write the schema revision, entry revisions, and template revisions in one write. Rewrite template bindings for renames.
  Done: `activateMigration` checks the draft revision, the schema version, and the dry run token, then writes everything in one transaction.
- [x] **5.3 Add the review screen and MCP tools.** Show the dry run in the admin: affected entries, values before and after, failures, and templates. Add the migration draft save (`mcp:write`), read, and dry run (`mcp:read`) tools. Do not add an activation tool.
  Done: `/admin/migrations` (list, editor, dry run review, activation), and the tools `cms.migrations_list`, `cms.migrations_get`, `cms.migrations_dry_run`, and `cms.migrations_save_draft`.
- [x] **5.4 Exercise the product example.** Rename a field and convert text prices to integers on `produk`. Supply values for the prices the converter cannot read. Activate, check the public pages, then undo with a reverse migration. Cover a stale activation, an entry saved after the dry run, and a migration over the entry limit.
  Done: `migrations.test.ts` (draft and dry run through MCP, activation, public pages, reverse migration, a stale base version, an entry saved after the dry run, the limit, and an activation at the limit), and a rename and its reverse in the browser on the dev server.

**Exit:** CMS-10 passes. Activation still happens only in the browser admin.

Phases 6 to 11 build SPEC §7 for the non-technical site owner. Their order is the user's decision of 2027-01-02.

## Phase 6: Correct the built product

- [x] **6.1 Keep the publication date.** Migration with a first-publication column, backfilled from `published_at`, and an index for public lists. Sort by it and make it bindable.
- [x] **6.2 Track references.** A table of the media and entries that each draft and published revision uses, backfilled by migration and written with every entry write (save, publish, unpublish, restore, clear, migrate, delete). Use it in `publicMediaObject`, `mediaUses`, and `referencesTo`. The table's `field` column also fits values inside text and nested fields; Phases 7 and 9 add the code that finds them.
- [x] **6.3 Cache public reads.** `Cache-Control`, a short Worker cache cleared by same-isolate writes, and `304` for images. Test the row targets with 1,000 entries.
- [x] **6.4 Refuse shadowing routes** in `createBinding`, in both directions.
- [x] **6.5 Page titles. Needs the starter first:** a title slot for public pages in `src/renderer.tsx`, with the site title as default. `usecase/blog` works around its absence with a script in `src/project/head.tsx`. Then sync and pass `RenderInput.title`.

**Exit:** the four review findings are gone. **Tests:** CMS-11 to CMS-14.

## Phase 7: Write and publish with ease

- [x] **7.1 Prototype** the editor, simple sidebar, menu and appearance screens, and block editor in `prototypes/`, and review them with the user.
- [x] **7.2 Visual editor.** (`46b0f958b2`) Tiptap, with the toolbar of `src/features/siteposts/app/RichText.tsx` in `usecase/jagawp` as a model. First prove the Markdown round trip on a fixed set of documents; fall back to plain text when it would change one. Load the editor only on the entry screen.
- [x] **7.3 Images in text** by media ID: renderer, alt text, and reference tracking.
- [x] **7.4 "Terbitkan", "Pratinjau", and "Lihat di situs".** One RPC method saves and publishes atomically.
- [x] **7.5 Simple and advanced mode,** the owner's words, times in the history, and every type in the sidebar. Check first whether `navVisible` and `client.ts` can list types from the database; if not, this needs a slot in the starter first.

**Exit:** an owner writes, previews, and publishes an illustrated article without technical words. **Tests:** CMS-15 to CMS-17.

## Phase 8: Run the site without code

- [x] **8.1 Menus and home page.** Until the owner saves, the header keeps its one link to the articles and `/` answers as before; a page as home gives the list that was at `/` its own address (`/posts`) unless it is taken.
- [x] **8.2 Appearance, footer, and contact** through the plugin's settings and `src/project/public.tsx`. Reuse the starter's `brand` plugin for the logo. Add the time zone setting (WIB, WITA, WIT; default WIB) and use it for the publication day (`dayOf` in `templates/server.ts`); `usecase/blog` has such a setting (`src/features/blog/{contract,settings}.ts`).
- [x] **8.3 SEO, sitemap, robots, and feed.** Copy the approach and tests of `usecase/blog`: `src/project/page-head.ts`, `head.tsx`, and `src/features/blog/public/xml.ts`.
- [x] **8.4 List pages and relation archives,** with `/kategori/:slug` for new and upgraded sites. An upgrade leaves changed templates and taken addresses alone.
- [x] **8.5 Redirects** for changed addresses.

**Exit:** an owner runs a complete content site without the advanced mode. **Tests:** CMS-18 to CMS-20.

## Phase 9: Make content types without JSON

- [x] **9.1 Prototype the type editor** (`docs/cms/prototypes/`). The user reviews it before anything of this phase is built: no reviewed prototype has the type editor.
  Done: `owner-types.html` and `owner-type.html` (`88ca6933e9`). The user approved the look on 2027-01-02; SPEC §7.6 and decisions 15 to 22 record the answers.
- [x] **9.2 Type and field form** on the existing dry run and activation, with help text and "show only when". It offers the field kinds of that time; `group`, `repeater`, and `gallery` join it in 10.6.
  Done: `singular`, `help`, `showIf`, and `format: "rupiah"` in the definition; hidden values left out of everything public; the screens `/admin/content-types` with a form and a plain summary before saving (`content-types/form.ts`, `form-server.ts`, `/api/admin/type-editor`); the sidebar order of decision 21, by `nav.order` in `src/project/config.ts`. A save that needs entries converted is still refused (9.3).
- [x] **9.3 Automatic migrations** in plain words, asking only for values that cannot be converted.
  Done: the form writes the migration of SPEC §1 itself; the summary names by entry title what disappears, converts, or is filled in, for the draft and the published version, asks only for values no converter reads, and everything is saved in one write. Restoring an old revision leaves out and names what no longer fits. The limit of one save is now 1,000 entries and 8 million characters (measured, SPEC §1).
- [x] **9.4 Standard list and detail pages** for a new type, with the lists of 8.4 and the menus of 8.1. Also point the built-in article page’s “← Semua catatan” at the article list: it goes to `/`, which is not the list when a page is the home page.
  Done: a type with pages gets a list and a page per entry as ordinary templates (`templates/standard.ts`), remade on save while unchanged (`cms_0020_standard_pages` records which are Ruang's); pages can be turned off and the address changed with redirects (`templates/type-pages.ts`); the form shows both pages before saving and offers the menu afterwards; `list.url` is bindable and the unchanged article page uses it for its back link.
- [x] **9.5 Delete** unused types, templates, and migration drafts.
  Done: a type is deleted from its form with its pages, migrations, and history in one write, or every reason is named (`content-types/remove.ts`); media stays. Advanced mode deletes a template that no address or home page uses, and a migration draft that never ran.

**Exit:** an owner adds and changes a content type in the browser. **Tests:** CMS-24, CMS-26 to CMS-29.

## Phase 10: Compose pages from blocks

Two releases: the new field kinds first, useful on their own for the owner’s types, then blocks. In each, the data rules come before the screens. The details of SPEC §7.4 were settled in 10.1.

- [x] **10.1 Prototype and open decisions** (`docs/cms/prototypes/`). The user reviews them before anything of this phase is built.
  Done: prototypes of the 13 blocks, row editing, the Halaman upgrade, and the new kinds (`1475eaf0f1`). The user agreed to them and to SPEC §7.4 items 1 to 12 on 2027-01-02 (decisions 23 to 26).

### Release A: groups, rows, galleries, and more field kinds (0.7.0)

- [x] **10.2 Nested data rules:** `group`, `repeater`, and `gallery` in the definition contract, entry validation with errors that name the row, limits, `public`, reference tracking and media access. Definitions come in through JSON; no new screens.
  Done: errors are keyed by path (`varian.1.harga`) and start with the row (“Varian 2: …”); `publicData` is the one filter for everything visitors get; references record the place without row numbers (`varian.foto`). `nested.test.ts`.
- [x] **10.3 Nested values through change:** restore, schema migrations (fields inside rows, per row), the new converters.
  Done: migration operations name sub-fields by path (`varian.harga`; rename only within the same group or row), apply per row, and report failures and answers by path (`varian.1.harga`); the type form’s summary names entry and row; restoring leaves out only what no longer fits and names it; new converter `gallery`. Converters for link, email, and multiple relations come with those kinds in 10.7; template bindings follow renamed sub-fields in 10.4. `nested-change.test.ts`.
- [x] **10.4 Nested values shown:** standard pages and lists, template bindings, MCP schemas.
  Done: templates bind `entry.group.sub`, and lists `entry.rows`, `entry.gallery` (`item.image`), and nested ones; a list of rows shows all rows (a list of entries keeps its page size). Standard pages label every value down to two containers, and drop field names, then fields, rather than pass the 200-node limit. `nested-pages.test.ts`.
- [x] **10.5 Rows in the entry form:** add, order by button and drag, duplicate, delete with undo; usable at 360 px.
  Done: `admin/entries/{Rows,FieldControl,values}.tsx`; a gallery takes several pictures at once. Found and fixed on the way: since 0.6.0 the save dialog sent a typed number as text, so a question about a number field could not be answered there.
- [x] **10.6 The type form for group, repeater, and gallery,** with the change summary that names rows.
  Done: the form edits one level inside a group or a row (short text, long text, number, yes or no, date, choice, picture; each with “required” and “shown on the site”), with delete then “Urungkan”. A removed name is never given to another sub-field; two sub-fields of one label are refused by the server too. What only a JSON file can make inside (deeper groups, relations, Markdown) stays as it is. `nested-form.test.ts`.
- [x] **10.7 Multiple relations, link, and email,** in data and screens; picture shrinking at upload if confirmed. Release.
  Done: kinds `relations` (ordered, unique, at most 100; `restrict` or `clear`), `link` (the URL rule of §3), and `email`, at top level and in rows; converters `link`, `email`, and `relations`, and back to text; a link shows as a link named like the field, an email as a `mailto:` link, relations as a list of the published ones, with archives on the target's page for top-level fields. Pictures over 1600 px are shrunk in the browser (`admin/media/shrink.ts`): transparency kept, animations untouched, EXIF rotation applied, the original when shrinking fails or gains nothing. `nested-kinds.test.ts`, `shrink.test.ts`.

**Exit:** an owner gives a product variants and a gallery in the browser, and a migration keeps them. **Tests:** CMS-22 for nested fields.

### Release B: blocks (0.8.0)

From the review of the prototype, for 10.10 and 10.11: a compact block picker on phones (13 large cards are too long), blocks of even width on desktop, and no empty card under “Riwayat” on a new page.

- [ ] **10.8 `blocks` data rules:** the kind, the block definitions in code, validation, hidden and unknown blocks, references, and the public drawing of the first eight (hero, text, image with text, gallery, testimonials, FAQ, call to action, WhatsApp).
- [ ] **10.9 The Halaman upgrade, without its button:** the converter, restore of older revisions, the description fallback, MCP. Tested on a database made by 0.6.0.
- [ ] **10.10 The block editor** with the first eight blocks, usable at 360 px.
- [ ] **10.11 The other five blocks** (feature list, price list, latest entries, location, contact).
- [ ] **10.12 The upgrade button,** sites without pages start with blocks. Release.

**Exit:** an owner builds a landing page from blocks. **Tests:** CMS-21, and CMS-22 for blocks.

## Phase 11: Offer starter sites

- [ ] **11.1 The starter site format and installer,** in one write, with clash reporting.
- [ ] **11.2 Company profile and katalog produk,** with images licensed for redistribution.
- [ ] **11.3 First-run choice, dashboard checklist, and "Hapus isi contoh".**
- [ ] **11.4 Watch a non-technical person** set up a site. Put what blocks them into this plan before adding more starter sites.

**Exit:** a new installation becomes a presentable site in one sitting. **Tests:** CMS-23 and CMS-25.

## Later

Scheduled publishing, an editor role, a contact form, public search, image resizing, more starter sites, bulk actions, and import from WordPress.

## Progress log

- 2027-01-02: review of the built product on the dev server (903 tests passed, 9 skipped). SPEC §7 and Phases 6 to 11 drafted for the non-technical site owner. No code changed.
- 2027-01-02: steps 6.1 to 6.4 (CMS-11, CMS-12, CMS-14). Migrations `cms_0012` to `cms_0014`; 923 tests passed, 9 skipped. With 1,000 articles, uncached rows read went from 3,016 / 2,010 / 63,180 (`/`, one image, library page) to 71 / 2 / 83. CMS-13 waits for 6.5.
- 2027-01-02: the user settled the three questions of that work: WIB now and a time zone setting in Phase 8; a root `/:slug` is refused beside `/*path` (built); the next release is 0.3.0, after step 6.5 (the latest tag is `cms/v0.2.3`).
- 2027-01-02: step 6.5 (CMS-13) on the starter's `pageTitle` slot (starter PR 54, merged here). Phase 6 is done.
- 2027-01-02: 0.3.0 tagged (`cms/v0.3.0` at `4c9f12e894`). Step 7.1 prototypes built (`prototypes/owner-*.html`), not ticked until the user reviews them.
- 2027-01-02: step 7.1 (`30984e7a47`): the user approved the look and settled five design questions (SPEC §7, decisions 10 to 14); decision 5 (Markdown) confirmed with the plan.
- 2027-01-02: step 7.2 (`46b0f958b2`, CMS-15 in part). The editor reads with the public renderer's tokens and writes with its own serializer; `markdown.test.ts` proves the round trip. Tiptap 3.35.4. Bundle (gzip): admin chunk 38.38 to 39.28 kB, plus a lazy editor chunk of 192.62 kB.
- 2027-01-02: step 7.3 (`abad64dea9`, CMS-15). Text images are `![alt](/media/ID)`, the only images the renderer shows; they count as uses through `cms_references`. `cms_0015_text_images` indexes those already written, with an upgrade test from 0.3.0.
- 2027-01-02: step 7.4 (`ffc073eeec`, CMS-16). One write saves and publishes or changes nothing (`cmsSaveAndPublishEntry`, `cmsCreateAndPublishEntry`); the preview is an admin route (`/api/admin/entries/:id/preview`, `no-store`, `noindex`) that shows the draft with everything around it as it is live; conflicts offer the three choices.
- 2027-01-02: step 7.5 (`de48df358c`). The sidebar lists types from the database without a slot in the starter: `client.ts` reads `nav` on every render, and `NavSync` in the top bar asks the shell to render again. `cms.advanced` (off unless saved) hides three screens and changes no permission.
- 2027-01-02: Phase 7 verified at `de48df358c`: full suite 1050 passed, 9 skipped; `init-project --check` passed; an article page reads 13 rows uncached (14 with one image in the text), none when cached. Bundle (gzip): admin chunk 38.38 to 40.48 kB, lazy editor chunk 197.12 kB.
- 2027-01-02: Phase 7 accepted after review, with one correction: the owner's messages name content by title and type and field labels (`entries/names.ts`, five at most), never by number; numbers stay in API data, MCP messages, and advanced mode. An image in a text now sits on its own line in the editor and on the page.
- 2027-01-02: 0.4.0 released: the orchestrator pushed `usecase/cms` and the tag `cms/v0.4.0` at `8c04d984b7`; the Release workflow and the installer upload passed.
- 2027-01-02: the user changed the order after Phase 8: content types without JSON (9), then blocks (10), then starter sites (11). The type editor's standard pages use the lists of 8.4, and a new type needs the menus of 8.1.

## Verification per phase

Run `bun run check` and the focused Workerd test file for the behavior that changed. Cover the public URL and the admin authorization boundary in Worker tests. Open the changed admin and public views in the browser. Before the first release, run the branch release checks.

## Decisions before implementation

- Step 1.1 set the definition limits (SPEC §1 "Definition contract"), taken from the prototype.
- Step 1.3 set the media limits and Step 1.4 the recovery procedure (SPEC §2, RECOVERY.md). R2 holds only media bytes.
- Step 2.1 set the layout values, the binding grammar, and markdown-it without raw HTML (SPEC §3 "Template contract").
- Step 3.1 chose Markdown for the body of the built-in article and page types.
- Step 5.1 set the converter list and the entry limit (SPEC §1 "Migration contract"). One activation at the limit was measured.
- 2027-01-02: step 8.1 (`c3e4aceae9`, CMS-18 in part). Menus and the home page live in `cms_site` (`cms_0016_site`, with an upgrade test from 0.4.0); what visitors see of them is kept in memory until a write.
- 2027-01-02: step 8.2 (`8902820e6c`). The appearance is a set of hidden `cms.*` settings saved together; the time zone is on Pengaturan and decides publication days.
- 2027-01-02: step 8.3 (CMS-19 in part). Search settings are per revision (`cms_0017_seo`), so they are public only after "Terbitkan"; canonical and share addresses use the request's origin, as `usecase/blog` does; the sitemap and feed are kept in memory until a write and read 1,000 articles once (under 3,100 rows).
- 2027-01-02: step 8.4 (CMS-19 in part). A list is split by its node's `limit`; a relation archive is the template list `related.<type>.<field>`; `cms_0018_category_pages` adds `kategori-detail` at `/kategori/:slug` unless the address, the template name, or the fields were taken or changed. An archive's entries are read once and kept in memory until a write (1,000 articles in one category: about 3,100 rows once, then about 125 a page).
- 2027-01-02: step 8.5 (CMS-20 in part). `cms_0019_redirects` maps an old address to the entry, not to a destination, so redirects cannot chain; it is read only for a path nothing else answers. Publishing and unpublishing remember the old addresses of the entry and its subpages.
- 2027-01-02: Phase 8 reviewed and accepted. The sidebar group of the starter's screens is “Kelola” (`nav.group` in `src/project/config.ts`).
- 2027-01-02: step 9.1 approved. What the prototype needed beyond the product (help text, “show only when”, the singular name, rupiah, standard pages, address redirects, deleting) is settled in SPEC §1, §3, §5, and §7.6 before the build.
- 2027-01-02: 0.6.0 released: `cms/v0.6.0` at `63576ddb9e`, pushed by the orchestrator; CI and the Release workflow passed and the three files were uploaded. The user said to go on with Phase 10; the trial on a real Cloudflare site comes later.
- 2027-01-02: step 10.1 built (prototypes and SPEC §7.4 proposals), not ticked until the user reviews it. Phase 10 was split into two releases.
- 2027-01-02: release A built (10.2 to 10.7) and its notes written for 0.7.0; no schema change. Near the limits in local workerd: a 253,000-character entry with 100 rows of 20 fields, 100 pictures, and 100 relations saves, publishes, and draws in under 40 ms each (publish: 1,505 rows written; its public page: 239 rows read, 518 KB of HTML); a migration of 1,000 entries and 7.5 million characters takes 1.2 s to summarise (49,000 rows read) and 1.7 s to save (89,000 read, 58,000 written, over half a day's free writes). A summary line lists at most 2,000 values and counts the rest. A 0.6.0 database restored into this code gave the same rows, schema, public pages, and API answers.
- 2027-01-02: release A reviewed (data work accepted). Corrected before 0.7.0: standard pages draw rows as bordered cards, a group in a frame, and a link as a button (new template props `frame`, `cards`, `look`; `standard-0.6.0.test.ts` holds 0.6.0 layouts, drawing, and style rules to what 0.6.0 made); a save that would ask more than 100 values is refused (SPEC §7.4, items 13 and 14).
