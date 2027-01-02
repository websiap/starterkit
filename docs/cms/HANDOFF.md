# Ruang CMS handoff

Updated: 2027-01-02  
Branch: `usecase/cms`

## Where the work stands

[SPEC.md](SPEC.md) holds the approved direction; [PLAN.md](PLAN.md) tracks step status. The audience is the non-technical site owner (SPEC §7, PLAN Phases 6 to 11). The review artifact: https://claude.ai/artifact/UXjEf1S5txH3rfEwcAkeBr.

**0.3.0 is released as a tag: `cms/v0.3.0` at `4c9f12e894`** (Phase 6). The orchestrator pushed the tag and watches the Release workflow. Do not move or delete tags.

**Phase 7 is being built.** The user reviewed the 7.1 prototypes, approved their look, and settled the design questions (SPEC §7, decisions 10 to 14). Commits from 7.1 on are local, not pushed.

The prototypes: serve the folder (`python3 -m http.server --directory docs/cms/prototypes 5197`) and open `index.html`. "Untuk pemilik situs" holds the new `owner-*.html` screens (`assets/owner.js` is their data in `localStorage` and shell, `owner-site.js` the public site and previews, `owner-editor.js` the editor and blocks, `owner.css` their styles). They load nothing from outside. "Mode lanjutan" lists the older screens, unchanged: they still load from CDNs and keep separate data in `sessionStorage`.

Checked in Chrome: every owner screen at 1280 and 360 px (no sideways scroll, no console error, no outside request, no technical word), the main flows, the empty states, and keyboard use of the dialog, the phone menu, and a toolbar button. Not checked: a real phone or touch drag (only pointer events), a screen reader, Safari or Firefox.

Code state: at `e2c76519ae` the full test suite passed (934 passed, 9 skipped); only documents changed since. `bun run check` and `bun run init-project --check` passed with the prototype commit.

## Next

**Stopped mid-step 7.2 (usage limit, 2027-01-02).** 7.2 is built and committed: `markdown/{render,schema,document}.ts`, `admin/entries/MarkdownEditor.tsx`, `markdown.test.ts`. `bun run check`, the cms tests (171), and `bun run build` passed. Not done, so 7.2 is not ticked:

1. Browser check of the editor on port 5199 (desktop and 360 px, keyboard, link dialog, table buttons, an old article saved without edits). Never opened in a browser yet.
2. Tick 7.2 in PLAN with its commit, then 7.3, 7.4, 7.5.

Bundle (gzip): the admin chunk went from 38.38 to 39.28 kB; the editor is a lazy chunk of 192.62 kB (573 kB raw), loaded only for a Markdown field. For 7.3: the renderer still disables images; the planned stored form is `![alt](/media/ID)`, and old entries need an SQL backfill migration (`cms_0015`) into `cms_references`, because a textarea or MCP could already hold it. A `!` typed before a link to `/media/` must then be escaped by the writer.

## What exists

- `src/features/cms/content-types/`: the definition contract (`parseDefinition`, `LIMITS`), list, detail, dry run, and activation of compatible changes. The dry run calls `entryConflicts` (entries) and `templateConflicts` (templates). These are circular imports between `server.ts` files, which is safe because they export only functions.
- `src/features/cms/entries/`: `contract.ts`, `server.ts` (write rules, slugs, `referenceErrors`, `insertRevision`), `http.ts`, and `references.ts`, which owns the `cms_references` table: which media and entries each draft and published revision uses. **Every write that changes a revision, the published pointer, or a reference field's type or `public` flag calls `indexEntry` or `indexType`** (`references.test.ts` compares the table with the revisions).
- `src/features/cms/media/`: `contract.ts`, `server.ts` (the library page reads its total from `cms_media_total`, kept by triggers), `http.ts` (`304` on `If-None-Match`), and `testing.ts`.
- `src/features/cms/templates/`: `contract.ts` (catalog, `checkLayout`, `bindable`, `safeUrl`, `PATTERN`, `firstSegment`), `server.ts` (revisions, bindings, `coveredPage`, `resolvePath`, `previewTemplate`, `PublicData`), `render.tsx`, `TemplatePage.tsx`, `routes.ts` (file-route conflicts), and `http.ts`.
- Page titles: `RenderInput.title` (entry title, or the type's label for a list; null on `/`) is set as the starter's `pageTitle` by the public fallback and the template preview.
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

- The full suite is faster as two concurrent shards with the same total workers: `bun run test --shard=1/2 --maxWorkers=1 --testTimeout=20000 --hookTimeout=30000` and `--shard=2/2` (95 s against 143 s on a busy machine).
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
