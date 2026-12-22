# Keepit: plan

Checklist for [SPEC.md](SPEC.md). Tick a box only when the item works in `bun run dev` and its tests pass
(`bun run check`, `bun run test`). Each phase ends with a manual pass (the web UI in a browser and, from phase 1, the
Karakeep mobile app against a reachable dev or deployed Worker) and a rewrite of `HANDOFF.md`. Before each item, check
SPEC's "Reuse" table and the other branches.

Status: branch made and spec written 2026-12-06; starter synced and both documents reviewed 2026-12-22. Nothing built yet.

## Phase 0: project

- [x] `bun run init-project keepit --app-name "Keepit"` (worktree `../websiap-starterkit-keepit`)
- [x] `bun run init-project --check` passes
- [ ] `src/project/config.ts`: `login: 'email'`, `disabled: ['home', 'notes']`, nav
- [ ] `src/project/settings.overrides.ts`: public signup off
- [ ] Dependencies: `@trpc/server@^11`, `superjson@^2`; check the Worker still builds and note the bundle size
- [ ] Plugin skeleton: `src/features/keepit/` (`plugin.ts`, `contract.ts`, `schema.ts`, `trpc.ts`, `server.ts` split
      by module as they come); `serverApi` with `rootPaths: ['api/trpc', 'api/assets']` (SPEC "Starter paths")
- [ ] Migration `keepit_0001_core` (`after: ['auth']`): `users.email` + unique index, `kp_api_keys`, `kp_bookmarks`,
      `kp_links`, `kp_texts`, `kp_assets`, `kp_tags`, `kp_bookmark_tags`, `kp_lists`, `kp_list_items`,
      `kp_user_settings`, `kp_prompts`, `kp_search` (FTS5), `kp_jobs`, `kp_rate` (rowless)
- [ ] R2 binding `FILES` in `wrangler.jsonc`; `src/project/env.d.ts`
- [ ] tRPC endpoint: `routes/api/keepit-app/api/trpc/[procedures].ts` (GET and POST) through the fetch adapter, context
      = the user from the Bearer key or null, `authed` middleware (`UNAUTHORIZED`), error formatter that never leaks
      internals; `GET /api/health`
- [ ] Test helper: a tRPC batch client in tests (superjson, Bearer) built on `call()` from `tests/helpers.ts`; tests at
      `/api/trpc` for batching, an unknown procedure (`NOT_FOUND`), a missing key (`UNAUTHORIZED`), a POST without
      Origin accepted
- [ ] `scripts/keepit-compat.ts` and `docs/keepit/COMPAT.md` (reference commit, app 1.16.0, procedure table)

## Phase 1a: sign in, save, organize

- [ ] `config.clientConfig` (SPEC values); `apiKeys.exchange` (attempt limit, must-change-password refused),
      `validate`, `revoke` (only itself); key format and hashing; tests (wrong password, rate limit, revoked key, deleted
      account, another key's id refused)
- [ ] Web "Kunci API" page (list, create with the key shown once, revoke) and the help page for the app
- [ ] `users.whoami`, `settings`, `updateSettings` (all fields stored, defaults), `stats`; `subscriptions.*` and the
      other stubs (SPEC "Stubs"), each tested for its shape
- [ ] Bookmarks: `createBookmark` (link/text, duplicate link → `alreadyExists`), `getBookmark`, `getBookmarks`
      (filters, cursor, sort), `updateBookmark`, `deleteBookmark`; FTS row kept in step in each write. Until 1b a link has
      `crawlStatus: 'success'`, no job, and its URL as title; `type: 'asset'` answers `BAD_REQUEST`
- [ ] Tags: `updateTags`, `tags.list` (sort, filters, paging, counts by `attachedBy`), `get`, `create`, `update`, `delete`
- [ ] Lists (manual): `list`, `get`, `create` (smart refused), `edit` (parent, no cycles; `public: true` refused),
      `delete`, `addToList`, `removeFromList`, `getListsOfBookmark`, `stats` (a `Map` through superjson)
- [ ] Ownership tests: another user's bookmark, tag, list, key answer `NOT_FOUND`
- [ ] Manual pass with the Karakeep app: set server address, sign in, open every tab, share a link from another app, add
      a note, tag, favourite, archive, list, sign out; record what broke in COMPAT.md. Fix it before 1b

## Phase 1b: files, crawl, search

- [ ] Assets: `POST /api/assets` (image/PDF, 20 MB, order in SPEC "Data"; a failed row write leaves no object),
      `GET /api/assets/:id` (owner only, 404 otherwise); `createBookmark` type asset; orphan cleanup job
- [ ] `users.deleteAccount` (password checked, admin refused) and `userDeleted`: everything under `<userId>/` in R2 gone
- [ ] Crawl, basic: job on link create; fetch within limits, HTMLRewriter metadata, banner image to R2; `crawlStatus`
      always ends in `success` or `failure`; tests with a stubbed fetch (timeout, retries used up). Links saved in 1a get
      a job
- [ ] Search: query-language parser (own tests from the reference's cases), `searchBookmarks` with FTS and offset cursor
- [ ] Ownership tests for assets and search
- [ ] Manual pass with the app: an image, a PDF, a crawled link with its banner, search, delete a member account

## Phase 2: reading

- [ ] Reader view: choose the extractor (SPEC open question; measure bundle), sanitize, `htmlContent` with
      `includeContent` (1 MB limit); `recrawlBookmark`
- [ ] `getReadingProgress`, `updateReadingProgress`
- [ ] Highlights: `getForBookmark`, `getAll` (cursor), `create`, `update`, `delete`
- [ ] Smart lists (query stored, bookmarks resolved through the parser; validation: no free text)
- [ ] Web bookmark page (list, add, search, open)
- [ ] Import page (SPEC "Import"): Netscape HTML and Karakeep JSON, batches, lists and tags kept, low-priority crawl;
      tests (same file twice, nested lists, refused URLs)
- [ ] Rendering fallback (SPEC "Rendering fallback"): the admin setting, the `camofox` adapter, then `cloudflare`; tests
      with a stubbed renderer (used only after a poor plain fetch, tab always closed, failure keeps the first result)
- [ ] Manual pass: read an article in the app, highlight, resume reading on another device, import a real
      export, save a JavaScript-only page with the renderer on

## Phase 3: sharing

- [ ] List collaboration: invite by email, accept/decline/revoke, roles viewer/editor, leave, `userRole` on lists;
      collaborators read (and editors add) bookmarks in the list, nothing else of the owner
- [ ] Manual pass with two accounts on two phones

## Phase 4: AI

- [ ] Admin setting to turn Workers AI on; `clientConfig.inference` follows it
- [ ] Auto-tagging job (prompts, tag style, curated tags, language), `attachedBy: 'ai'`, `taggingStatus`
- [ ] `summarizeBookmark` and auto summary; `prompts.*`
- [ ] Image description and PDF text (`toMarkdown`) into the search text
- [ ] Vectorize: embeddings job, `searchMode` semantic/hybrid, `installer.json` index shape
- [ ] Manual pass on a deployed Worker with real bindings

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
