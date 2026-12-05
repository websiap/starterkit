# Keepit: plan

Checklist for [SPEC.md](SPEC.md). Tick a box only when the item works in `bun run dev` and its tests pass
(`bun run check`, `bun run test`). Each phase ends with a manual pass (the web UI in a browser and, from phase 1, the
Karakeep mobile app against a reachable dev or deployed Worker) and a rewrite of `HANDOFF.md`. Before each item, check
SPEC's "Reuse" table and the other branches.

Status: branch made and spec written 2026-12-06. Nothing built yet.

## Phase 0: project

- [x] `bun run init-project keepit --app-name "Keepit"` (worktree `../websiap-starterkit-keepit`)
- [x] `bun run init-project --check` passes
- [ ] `src/project/config.ts`: `login: 'email'`, `disabled: ['home', 'notes']`, nav
- [ ] `src/project/settings.overrides.ts`: public signup off
- [ ] Dependencies: `@trpc/server@^11`, `superjson@^2`; check the Worker still builds and note the bundle size
- [ ] Plugin skeletons: `src/features/keepit/` (`plugin.ts`, `contract.ts`, `schema.ts`, `trpc.ts`, `server.ts` split
      by module as they come) and `src/features/keepitassets/` (`plugin.ts`, routes only); `serverApi` prefixes
      `/api/trpc` and `/api/assets`
- [ ] Migration `keepit_0001_core` (`after: ['auth']`): `users.email` + unique index, `kp_api_keys`, `kp_bookmarks`,
      `kp_links`, `kp_texts`, `kp_assets`, `kp_tags`, `kp_bookmark_tags`, `kp_lists`, `kp_list_items`,
      `kp_user_settings`, `kp_prompts`, `kp_search` (FTS5), `kp_jobs`, `kp_rate` (rowless)
- [ ] R2 binding `FILES` in `wrangler.jsonc`; `src/project/env.d.ts`
- [ ] tRPC endpoint: `routes/api/trpc/[procedures].ts` (GET and POST) through the fetch adapter, context = the user
      from the Bearer key or null, `authed` middleware (`UNAUTHORIZED`), error formatter that never leaks internals;
      `GET /api/health`
- [ ] Test helper: a tRPC batch client in tests (superjson, Bearer) built on `call()` from `tests/helpers.ts`; tests
      for batching, an unknown procedure (`NOT_FOUND`), a missing key (`UNAUTHORIZED`), a POST without Origin accepted
- [ ] `scripts/keepit-compat.ts` and `docs/keepit/COMPAT.md` (reference commit, app 1.16.0, procedure table)

## Phase 1: the app works (MVP)

- [ ] `config.clientConfig` (SPEC values); `apiKeys.exchange` (attempt limit, must-change-password refused),
      `validate`, `revoke`; key format and hashing; tests (wrong password, rate limit, revoked key, deleted account)
- [ ] Web "Kunci API" page (list, create with the key shown once, revoke) and the help page for the app
- [ ] `users.whoami`, `settings`, `updateSettings` (all fields stored, defaults), `deleteAccount` (password checked,
      R2 cleanup queued); `subscriptions.*` stubs; `prompts.list` → `[]`
- [ ] Assets: `POST /api/assets` (image/PDF, 50 MB, row + R2 in one accepted write), `GET /api/assets/:id` (owner
      only, 404 otherwise); orphan cleanup job
- [ ] Bookmarks: `createBookmark` (link/text/asset, duplicate link → `alreadyExists`), `getBookmark`, `getBookmarks`
      (filters, cursor, sort), `updateBookmark`, `deleteBookmark`; FTS row kept in step in each write
- [ ] Tags: `updateTags`, `tags.list` (sort, filters, paging, counts by `attachedBy`), `get`, `create`, `update`, `delete`
- [ ] Lists (manual): `list`, `get`, `create`, `edit` (parent, no cycles), `delete`, `addToList`, `removeFromList`,
      `getListsOfBookmark`, `stats` (a `Map` through superjson)
- [ ] Search: query-language parser (own tests from the reference's cases), `searchBookmarks` with FTS and offset cursor
- [ ] Crawl, basic: job on link create; fetch within limits, HTMLRewriter metadata, banner image to R2,
      `crawlStatus`; tests with a stubbed fetch
- [ ] Ownership tests: another user's bookmark, tag, list, asset, key answer `NOT_FOUND`
- [ ] Manual pass with the Karakeep app: set server address, sign in, share a link from another app, add a note and an
      image, tag, favourite, archive, list, search, sign out; record what broke in COMPAT.md

## Phase 2: reading

- [ ] Reader view: choose the extractor (SPEC open question; measure bundle), sanitize, `htmlContent` with
      `includeContent`; `recrawlBookmark`
- [ ] `getReadingProgress`, `updateReadingProgress`
- [ ] Highlights: `getForBookmark`, `getAll` (cursor), `create`, `update`, `delete`
- [ ] Smart lists (query stored, bookmarks resolved through the parser; validation: no free text)
- [ ] Web bookmark page (list, add, search, open)
- [ ] Manual pass: read an article in the app, highlight, resume reading on another device

## Phase 3: sharing and stats

- [ ] List collaboration: invite by email, accept/decline/revoke, roles viewer/editor, leave, `userRole` on lists;
      collaborators read (and editors add) bookmarks in the list, nothing else of the owner
- [ ] `users.stats`
- [ ] Manual pass with two accounts on two phones

## Phase 4: AI

- [ ] Admin setting to turn Workers AI on; `clientConfig.inference` follows it
- [ ] Auto-tagging job (prompts, tag style, curated tags, language), `attachedBy: 'ai'`, `taggingStatus`
- [ ] `summarizeBookmark` and auto summary; `prompts.*`
- [ ] Image description and PDF text (`toMarkdown`) into the search text
- [ ] Vectorize: embeddings job, `searchMode` semantic/hybrid, `installer.json` index shape
- [ ] Manual pass on a deployed Worker with real bindings

## Phase 5: other clients (only if asked)

- [ ] Karakeep browser extension: list its calls, fill gaps, manual pass
- [ ] `/api/v1` REST (then propose `serverApi.prefix` arrays on `main`), CLI, import, RSS feeds, rules

## Log

- 2026-12-06: Studied Karakeep (reference snapshot, mobile 1.16.0): the app uses tRPC v11 + superjson with Bearer API
  keys from `apiKeys.exchange`, plus 4 REST paths; about 60 procedures (SPEC "Procedures"). The user chose our own
  implementation (AGPL) and the name Keepit. Branch `usecase/keepit` made, spec and plan written.
