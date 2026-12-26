# Keepit: plan

Checklist for [SPEC.md](SPEC.md). Tick a box only when the item works in `bun run dev` and its tests pass
(`bun run check`, `bun run test`). Each phase ends with a manual pass (the web UI in a browser and, from phase 1, the
Karakeep mobile app against a reachable dev or deployed Worker) and a rewrite of `HANDOFF.md`. Before each item, check
SPEC's "Reuse" table and the other branches.

Status: branch made and spec written 2026-12-06. Phases 0 to 3 are done, tried by the user on a phone and on the first
deployed Worker (0.1.0, 2026-12-23). 4a released (0.2.1) and tried by the user, 2026-12-23. 4b released 2026-12-23 (0.3.0),
waiting for its manual pass.

## Phase 0: project

- [x] `bun run init-project keepit --app-name "Keepit"` (worktree `../websiap-starterkit-keepit`)
- [x] `bun run init-project --check` passes
- [x] `src/project/config.ts`: `login: 'email'`, `disabled: ['notes']`; `src/project/testing.ts` (accounts by email).
      Public signup is closed for good since 2026-12-26 (`src/project/settings.overrides.ts`)
- [x] Dependencies: `@trpc/server@^11`, `superjson@^2` (`@trpc/client` for tests); bundle size in the log
- [x] Plugin skeleton: `src/features/keepit/` with `serverApi` and `rootPaths: ['api/trpc', 'api/assets']` (SPEC
      "Starter paths")
- [x] Migration `keepit_0001_accounts`: `users.email` + unique index, `kp_api_keys`. Every other table comes with its
      feature, in a migration of its own: an applied migration can never be changed
- [x] API keys (`keys.ts`): made, checked, dead with their account; tests
- [x] tRPC endpoint (GET and POST through the fetch adapter), `authed` middleware, errors that never leak internals,
      `SERVICE_UNAVAILABLE` during a backup; `GET /api/health`
- [x] `config.clientConfig` and `users.whoami`: one public procedure and one that needs a key, to prove the endpoint
- [x] Test client (`testing.ts`: `@trpc/client`, superjson, Bearer, no Origin); tests at `/api/trpc` for batching, an
      unknown procedure, a missing or wrong key, a POST without Origin
- [x] `scripts/keepit-compat.ts`, `docs/keepit/COMPAT.md`, and the test that compares it with the router

## Phase 1a: sign in, save, organize

Each feature brings its tables in its own migration (`keepit_0002_...`).

- [x] `apiKeys.exchange` (attempt limit shared with the web login, must-change-password refused),
      `validate`, `revoke` (only itself); tests (wrong password, rate limit, revoked key, disabled
      account, another key's id refused)
- [x] Web: "Kunci API" page (list, create with the key shown once, revoke), a landing page on `/`, and the steps to
      connect the app on `/app`. `home` stays for `/admin`; `replace` gives us `/` and `/app`
- [x] `users.settings`, `updateSettings` (all fields stored, defaults), `stats`; `subscriptions.*` and the
      other stubs (SPEC "Stubs"), each tested for its shape
- [x] Bookmarks: `createBookmark` (link/text, saving a known link again as in SPEC), `getBookmark`, `getBookmarks`
      (filters, cursor, sort), `updateBookmark`, `deleteBookmark`. Until 1b a link has
      `crawlStatus: 'success'`, no job, and its URL as title; `type: 'asset'` answers `BAD_REQUEST`
- [x] Tags: `updateTags`, `tags.list` (sort, filters, paging, counts by `attachedBy`), `get`, `create`, `update`, `delete`
- [x] Lists (manual): `list`, `get`, `create` (smart refused), `edit` (parent, no cycles; `public: true` refused),
      `delete`, `addToList`, `removeFromList`, `getListsOfBookmark`, `stats` (a `Map` through superjson)
- [x] Ownership tests: another user's bookmark, tag, list answer `NOT_FOUND`; another key's id `FORBIDDEN`
- [x] Manual pass with the Karakeep app: set server address, sign in, open every tab, share a link from another app, add
      a note, tag, favourite, archive, list, sign out; record what broke in COMPAT.md. Fix it before 1b

## Phase 1b: files, crawl, search

- [x] R2 binding `FILES` in `wrangler.jsonc`; `src/project/env.d.ts`
- [x] Assets: `POST /api/assets` (image/PDF, 20 MB, order in SPEC "Data"; a failed row write leaves no object),
      `GET /api/assets/:id` (owner only, 404 otherwise); `createBookmark` type asset; orphan cleanup job
- [x] `users.deleteAccount` (password checked, admin refused) and `userDeleted`: everything under `<userId>/` in R2 gone
- [x] Crawl, basic: job on link create, on a changed URL, and on `recrawlBookmark`; fetch within limits, HTMLRewriter metadata, banner image to R2; `crawlStatus`
      always ends in `success` or `failure`; tests with a stubbed fetch (timeout, retries used up). Links saved in 1a get
      a job
- [x] FTS table `kp_search`: its migration fills it from the bookmarks saved in 1a; then kept in step in each write
- [x] Search: query-language parser (own tests from the reference's cases), `searchBookmarks` with FTS and offset cursor
- [x] Ownership tests for assets and search
- [x] Note on the admin Backup page (`backupNote`): files in R2 are not in the backup
- [x] Manual pass with the app: an image, a PDF, a crawled link with its banner, search, delete a member account

## Phase 2a: reading in the app

- [x] Filters without `LIKE` (a Durable Object refuses patterns over 50 bytes)
- [x] Reader view: Readability on linkedom, our own rewriting to a list of allowed elements, `kp_articles`, `htmlContent`
      with `includeContent` (1 MB limit); the article's text in the search index
- [x] `getReadingProgress`, `updateReadingProgress`
- [x] Highlights: `getForBookmark`, `getAll` (cursor, colour), `create`, `update`, `delete`; `has:highlights`
- [x] Smart lists (query stored, bookmarks resolved through the parser; validation: no free text)
- [x] Manual pass with the app: read an article, highlight, leave and continue reading, the Highlights tab, a smart list
- [x] On the first deployed Worker: a long article gets its reader view (SPEC "Open questions", computing time)

## Phase 2b: web and import

- [x] Web bookmark page (list, add, search, open, delete), with files opened through the session
- [x] Import page (SPEC "Import"): Netscape HTML and Karakeep JSON, batches, lists and tags kept, low-priority crawl;
      tests (same file twice, nested lists, refused URLs)
- [x] Rendering fallback (SPEC "Rendering fallback") with Cloudflare: the admin settings, the daily limit; tests with a
      stubbed browser (used only after a poor plain fetch, failure keeps the first result)
- [x] Manual pass: import a real export, look at the result on the web and in the app, open a PDF from the web page
- [x] On the first deployed Worker: a JavaScript-only page with the renderer on (Wrangler's local browser binding has no
      `quickAction`, so this cannot be tried locally)
- [ ] The `camofox` renderer, when the user's server is ready (SPEC "Rendering fallback" has its API)

## Phase 3: sharing

- [x] List collaboration: invite by email, accept/decline/revoke, roles viewer/editor, leave, `userRole` on lists;
      collaborators read (and editors add) bookmarks in the list, nothing else of the owner
- [x] Manual pass with two accounts

## Phase 4a: tags and summaries

- [x] Admin settings (on or off, calls per day), the `AI` binding; `clientConfig.inference` follows
- [x] Tags and summary in one call, after a page is read or a note is made (tag style, curated tags, language, the user's
      rules); `attachedBy: 'ai'`; statuses that always end; what is over the day's limit waits for the next day
- [x] `summarizeBookmark`; `prompts.*`
- [x] Admin page "AI": today's use, the last error, start and stop the older bookmarks
- [x] Manual pass on a deployed Worker: quality of tags and summaries, the summary button, a rule of one's own, neurons per
      call in Cloudflare's dashboard

## Phase 4b: images, PDFs, semantic search

- [x] Image description and PDF text (`toMarkdown`) into the search text; tags for both
- [x] Vectorize: embeddings job, `searchMode` semantic/hybrid, `installer.json` index shape; page "AI": what waits, "Bangun ulang indeks"
- [ ] Manual pass on a deployed Worker: updating through the installer (its Cloudflare access needs Vectorize), tags for a
      photo and a screenshot, a PDF, the three ways of searching in the app, the score threshold

## Phase 5: other clients (only if asked)

- [ ] Karakeep browser extension: `serverApi.cors`, list its calls, fill gaps, manual pass
- [ ] `/api/v1` REST (add `'api/v1'` to `rootPaths`), CLI, RSS feeds, rules

## Log

- 2026-12-06: Studied Karakeep (reference snapshot, mobile 1.16.0): the app uses tRPC v11 + superjson with Bearer API
  keys from `apiKeys.exchange`, plus 4 REST paths; about 60 procedures (SPEC "Procedures"). The user chose our own
  implementation (AGPL) and the name Keepit. Branch `usecase/keepit` made, spec and plan written.
- 2026-12-22: Synced the starter (69+ commits; `serverApi.rootPaths` and `cors` are new). Reviewed SPEC and PLAN against
  Karakeep 1.16.0's sources: one plugin instead of two, stubs and `users.stats` moved to phase 1, `has:` search
  qualifiers, `validate`/`revoke` behaviour, upload order, statuses that always end, size limits, public lists refused.
  Phase 1 split into 1a and 1b so the real app is tried early.
- 2026-12-22: Compared the plan with Karakeep's own features. Import moved from phase 5 to phase 2; a rendering fallback
  (camofox-browser or Cloudflare Browser Rendering, off by default) added to phase 2.
- 2026-12-22: Phase 0 built. Changes to the plan: the first migration holds only accounts and keys; R2 moved to 1b and
  disabling `home` to 1a, when something uses or replaces them; `clientConfig` and `whoami` moved up. Worker size (gzip
  of `dist/keepit`): 263 KiB before tRPC, 300 KiB after (the limit is 3 MB).
- 2026-12-22: Phase 1a built, not yet tried with the real app. Changes to the plan: `home` stays (only `/` and `/app` are
  replaced), the help steps are on `/app`, the FTS table moved to 1b (nothing searches in 1a, and a migration cannot be
  changed later), `searchBookmarks` answers "not configured" until then. Worker size: 313 KiB gzip.
- 2026-12-22: Phase 1a finished: the user tried the Karakeep app on an Android phone against the built Worker
  (`vite preview` over Tailscale) and reported no errors.
- 2026-12-22: Phase 1b finished: the user tried it with the app on an Android phone and reported no
  errors. Tried before on a local server: an image and a PDF, nine public
  addresses (articles, a video page, a picture, a PDF, a missing page), search. Changes to the plan: a trigger on
  `kp_assets` queues the deletion of R2 objects, `recrawlBookmark` moved here from phase 2, `is:broken` finds links that
  could not be read. Worker size: 325 KiB gzip.
- 2026-12-22: Phase 2 split into 2a and 2b; 2a built, not yet tried with the real app. Measured before choosing the
  extractor (in Node): a 2 MB Wikipedia page 0.7 s, ordinary articles under 0.1 s, the front page of a news
  site over 1 s, so large pages that do not look like an article are skipped. Worker size: 490 KiB gzip.
- 2026-12-22: Phase 2a tried by the user with the app on an Android phone: everything worked. Still open: the computing
  time on a deployed Worker.
- 2026-12-22: Phase 2b built, not yet tried with a real export. The user chose Cloudflare as the first renderer; Camofox
  waits for the server. `compatibility_date` moved to 2026-03-24, which `quickAction` needs; all tests passed on that
  change alone. Measured rows written: 17.2 to store an imported bookmark with two tags, 17 to read its page. So one page is
  read every 45 seconds instead of the 30 first planned. Tried locally in a browser, at 1280 and 360 px: a file of 1000
  bookmarks in 1.9 s, and the same file again added nothing. With the renderer on, a JavaScript-only page reached the call
  to the browser, which failed locally, and kept its first result. Worker size: 496 KiB gzip.
- 2026-12-22: Phase 3 built, not yet tried with the app. Measured rows read: 86 for a user's lists (20 own, one shared), 363
  for their sizes, 984 to open a shared list of 300 bookmarks (three per bookmark in it, for each page). Worker size:
  499 KiB gzip.
- 2026-12-22: First release for the installer, tag `keepit/v0.1.0` (`src/project/installer.json`), before the manual passes
  of 2b and 3. The installer had to learn the `browser` binding (`usecase/installer`); it must be deployed with that
  before it can install Keepit. Package: 502 KiB gzip.
- 2026-12-23: 0.1.0 installed by the user through the web installer. The user went through the list of checks for 2b, 3, the
  reader view, and the browser on the deployed Worker, and reported everything normal.
- 2026-12-23: Phase 4 split into 4a and 4b, because the model cannot run in local tests; 4a built. The user chose Workers AI as
  the only provider for now, and older bookmarks only when an admin starts them. Measured with 3000 bookmarks: 44 rows read
  and 32 written to tag one with three new tags, 2001 read to count 1000 older ones (the admin page), 5004 read to start
  them. Worker size: 521 KiB gzip.
- 2026-12-23: Released 4a for the installer, tag `keepit/v0.2.0`, before its manual pass: the model only answers on Cloudflare.
- 2026-12-23: One menu for `/app` and `/admin` (`areas: 'combined'`), at the user's request: the settings were a change of sides
  away. Released as `keepit/v0.2.1`; 4a's manual pass is still open.
- 2026-12-23: The user tried 4a on the deployed Worker: everything normal. 16 calls took at most 116.5 neurons, about 7 each, so
  the default limit went from 300 to 1000 calls a day.
- 2026-12-23: 4b built. Measured with 3000 bookmarks: 326 rows read and 78 written to index 20, 2964 read for the page "AI",
  12 014 read and 6006 written to start the index again; a search reads 283 by words, 26 by meaning (2 hits), 289 with both.
  Before, every search by words read all of the user's bookmarks once more to show a page (3244): fixed. Worker size: 525 KiB
  gzip.
- 2026-12-23: Released 4b for the installer, tag `keepit/v0.3.0`, before its manual pass: the models and Vectorize only answer on Cloudflare.
- 2026-12-26: Public signup closed for good: `src/project/settings.overrides.ts` hides `auth.publicSignup`, so a value saved
  before does not count (signup proves no address, and lists are shared by address). The login page now says how to get an
  account, for whoever comes from the app's "Sign up". Test: `closed-signup.test.ts`. Release notes for 0.3.1 written.
- 2026-12-26: Released for the installer, tag `keepit/v0.3.1`.
