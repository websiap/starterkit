# Keepit: spec

Branch `usecase/keepit`, Worker `keepit` (class `KeepitDb`). A bookmark keeper (links, notes, images, PDFs) on
Cloudflare, built on the starter, whose API is **compatible with the Karakeep mobile app**: a user types this Worker's
address into the Karakeep app (iOS/Android) and uses it as their server. Later the Karakeep browser extension too.

## Reference and licence boundary

- Karakeep (github.com/karakeep-app/karakeep) is **AGPL-3.0**. We do **not** copy its code, tests, prompts, UI text, or
  images, and we never use its name or logo in our product (the UI says "Keepit"). Decision (2026-12-06, the user):
  our own implementation.
- What we take from it is the **protocol**: procedure names, input and output shapes, error codes, and behaviour the app
  depends on. We read its sources as a reference and write our own code from this spec.
- Reference snapshot: `~/.opensrc/repos/github.com/karakeep-app/karakeep/main` on the author's machine (fetched
  2026-12-06 with `opensrc path karakeep-app/karakeep`; mobile app version 1.16.0, `apps/mobile/app.config.js`). Useful
  files: `packages/trpc/routers/*.ts` (procedures), `packages/shared/types/*.ts` (shapes),
  `packages/shared/searchQueryParser.ts` (search language), `packages/shared-react/providers/trpc-provider.tsx` (client
  link), `apps/mobile/lib/*` (what the app calls), `packages/api/routes/assets.ts` (uploads).
- The app follows Karakeep releases from the stores. A newer app may call a procedure we lack: we track releases (see
  "Keeping up").

## Clients

| Client | Status |
|---|---|
| Karakeep mobile app | Target. Everything it calls (below) works or is switched off through `config.clientConfig`. |
| Karakeep browser extension | Later (PLAN phase 5). Same login and tRPC; checked against its calls then. |
| Karakeep CLI, REST `/api/v1`, MCP | Later (phase 5), only if asked. |
| Karakeep web app | Never. Our web UI is the starter's SPA with our own pages. |

## Wire protocol

- **tRPC v11**, client `httpBatchLink` with `transformer: superjson` at `{address}/api/trpc`. Queries are `GET
  /api/trpc/<a.b>,<c.d>?batch=1&input=<json>`, mutations `POST /api/trpc/<a.b>?batch=1` with a JSON body
  `{"0": {"json": ..., "meta": ...}}`. Several procedures share one request (the path segment is comma-joined).
- The server uses `@trpc/server` (MIT) with its fetch adapter, and `superjson` (MIT). We do not add zod: each
  procedure's input parser is a plain function from our `contract.ts` (tRPC accepts `(input: unknown) => T`), throwing
  `TRPCError({ code: 'BAD_REQUEST' })`. Outputs are typed in TypeScript; tests check their shape.
- superjson must carry `Date` for every date field and a `Map` for `lists.stats` (`stats: Map<listId, count>`).
- **Auth**: `Authorization: Bearer <apiKey>` on every call; no cookies. Public procedures: `config.clientConfig`,
  `apiKeys.exchange`, `apiKeys.validate`.
- Errors are `TRPCError` codes the app reacts to: `UNAUTHORIZED` (bad/no key: app signs out), `NOT_FOUND` (also for
  records the user may not see), `BAD_REQUEST`, `FORBIDDEN`, `TOO_MANY_REQUESTS`, `INTERNAL_SERVER_ERROR`. Messages are
  in English inside the tRPC layer (the app shows them; it is an English app). Our own web UI stays Indonesian.
- REST endpoints the app calls besides tRPC:
  - `GET /api/health` → `{ status: "ok", message }` (public).
  - `GET /api/version` → the starter's existing answer already has `version` (the app shows it). Nothing to add.
  - `POST /api/assets` (multipart, field `file` or `image`, Bearer) → `{ assetId, contentType, size, fileName }`.
  - `GET /api/assets/:id` (Bearer) → the bytes, with `Content-Type`, `Content-Length`, range support for video/PDF
    later.

### Starter paths and checks

- The starter refuses writes outside a `serverApi` prefix without a same-site `Origin` (`src/index.tsx`), and wants a
  session on every other `/api/**`. The app sends neither. So `/api/trpc` and `/api/assets` are `serverApi` prefixes,
  where our routes check the Bearer key themselves.
- A plugin has one `serverApi` prefix. Decision: **two project plugins**, `keepit` (prefix `/api/trpc`: the tRPC
  router and all data) and `keepitassets` (prefix `/api/assets`: upload and download, calling `keepit`'s RPC methods).
  No change to `main`. If `/api/v1` comes (phase 5), we then propose `serverApi.prefix: string | string[]` on `main`
  instead of a third plugin.
- Route files: `keepit/routes/api/trpc/[procedures].ts` (one segment holds the comma-joined names; the starter has no
  API catch-all and needs none), `keepitassets/routes/api/assets/index.ts` (POST, `upload = { maxSize }`) and
  `[id].ts` (GET). `/api/health` is `keepit/routes/api/health.ts` with `access = 'public'`.

## Procedures

What the mobile app calls (directly, and through the `shared-react` hooks it imports), with the phase that builds it.
Anything else the app might call answers `NOT_FOUND` (tRPC's default for an unknown procedure).

| Router | Procedures | Phase |
|---|---|---|
| `config` | `clientConfig` | 1 |
| `apiKeys` | `exchange`, `validate`, `revoke` | 1 |
| `users` | `whoami`, `settings`, `updateSettings`, `stats`, `deleteAccount` | 1 (`stats` 3) |
| `bookmarks` | `createBookmark`, `updateBookmark`, `deleteBookmark`, `getBookmark`, `getBookmarks`, `searchBookmarks`, `updateTags` | 1 |
| `bookmarks` | `recrawlBookmark`, `getReadingProgress`, `updateReadingProgress` | 2 |
| `bookmarks` | `summarizeBookmark` | 4 |
| `bookmarks` | `preserveOfflineCopy`, `preserveVideo` | answer `BAD_REQUEST` ("not supported on this server"); the app hides video through `clientConfig` |
| `tags` | `list`, `get`, `create`, `update`, `delete` | 1 |
| `lists` | `list`, `get`, `create`, `edit`, `delete`, `addToList`, `removeFromList`, `getListsOfBookmark`, `stats` | 1 (smart lists 2) |
| `lists` | `getCollaborators`, `addCollaborator`, `removeCollaborator`, `updateCollaboratorRole`, `getPendingInvitations`, `acceptInvitation`, `declineInvitation`, `revokeInvitation`, `leaveList` | 3 |
| `highlights` | `getForBookmark`, `getAll`, `create`, `update`, `delete` | 2 |
| `prompts` | `list`, `create`, `update`, `delete` | 4 (`list` returns `[]` from phase 1) |
| `subscriptions` | `getSubscriptionStatus`, `getQuotaUsage`, `syncWithRevenueCat` | 1, as stubs: no tier, no quota, `revenueCat.isConfigured: false` |

Shapes (from `packages/shared/types`, rewritten by us in `contract.ts`):

- **Bookmark**: `id, createdAt, modifiedAt, title, archived, favourited, taggingStatus, summarizationStatus,
  embeddingStatus, note, summary, source, userId, tags[{id,name,attachedBy:'ai'|'human'}], assets[{id,assetType,
  fileName,size}], content`. `content` is one of `link` (`url, title, description, imageUrl, imageAssetId,
  screenshotAssetId, favicon, htmlContent, crawledAt, crawlStatus, author, publisher, datePublished, ...`), `text`
  (`text, sourceUrl`), `asset` (`assetType:'image'|'pdf', assetId, fileName, sourceUrl, size, content`).
  `htmlContent` is only filled when `includeContent` is true.
- **createBookmark** input: `type` link/text/asset plus optional `title, archived, favourited, note, summary,
  createdAt, source`. Output: the bookmark plus `alreadyExists` (a link the user already saved returns that bookmark).
  URLs: http(s) only.
- **getBookmarks**: filters `archived, favourited, tagId, listId, limit (≤100, default 20), cursor {createdAt, id},
  sortOrder asc|desc, includeContent` → `{ bookmarks, nextCursor }`.
- **searchBookmarks**: `text, limit, cursor {ver:1, offset}, sortOrder (relevance default), searchMode` →
  `{ bookmarks, nextCursor }`. Only `fts` until phase 4 (`semantic`/`hybrid` answer `BAD_REQUEST` while
  `search.semanticSearchEnabled` is false).
- **updateTags**: `attach`/`detach` of `{tagId?|tagName?, attachedBy}` → `{ attached: ids, detached: ids }`. Tag names
  are trimmed and lose leading `#`; unique per user.
- **Tag list**: `nameContains, ids, attachedBy, sortBy name|usage|relevance, cursor {page}, limit` →
  `{ tags[{id,name,numBookmarks,numBookmarksByAttachedType}], nextCursor }`.
- **List**: `id, name, description, icon (emoji), parentId, type manual|smart, query, public, hasCollaborators,
  userRole owner|editor|viewer|public`. Smart lists hold a search query with no free text.
- **Highlight**: `id, bookmarkId, userId, createdAt, startOffset, endOffset, color yellow|red|green|blue, text, prefix,
  suffix, note`; `getAll` adds `bookmark {title,url}` and pages by `{createdAt,id}`.
- **User settings**: `bookmarkClickAction, archiveDisplayBehaviour, timezone, backupsEnabled, backupsFrequency,
  backupsRetentionDays, readerFontSize, readerLineHeight, readerFontFamily, autoTaggingEnabled,
  autoSummarizationEnabled, tagStyle, curatedTagIds, inferredTagLang`. We store and return them all; backups fields
  are stored but do nothing (the starter's admin backup covers the server).
- **whoami**: `{ id, name, email, image, localUser: true }`. IDs are strings everywhere (our integer user id as text).

## Search language

`searchBookmarks` and smart lists take Karakeep's query language: free text plus qualifiers `is:fav|archived|tagged|
inlist|link|text|media|broken|highlights|notes`, `#tag`/`tag:`, `list:`, `url:`, `title:`, `source:`, `after:`,
`before:`, `age:`, `feed:`, negation with `-`, `and`/`or` and parentheses. We write our own parser to the same
behaviour; `searchQueryParser.test.ts` in the reference lists the cases to match (we write our own tests from them).
Free text goes to FTS5; qualifiers become SQL. `feed:` and `is:broken` match nothing until feeds and link checks exist.

## Accounts and API keys

- Accounts are starter accounts with **`login: 'email'`** (`src/project/config.ts`): the app's login form asks for an
  email, and lists share by email. Migration adds `users.email` (`after: ['auth']`, as the starter's comment says).
- `apiKeys.exchange({ keyName, email, password })`: checks the password like the starter's login (same attempt limit:
  `reserveAttemptKeys`/`clearAttemptKeys`, `activeAccount`, `verifyPassword` from `auth/server.ts`), refuses accounts
  that must change their password, then creates a key and returns `{ id, name, key, createdAt, scopes }`.
- A key is `kp_<keyId>_<secret>`; we store `keyId` and `SHA-256(secret)` with `AUTH_PEPPER`, never the secret. Each
  call looks the key up by `keyId` and compares in constant time. A key of a deleted or disabled account is dead.
  `scopes` is stored (`fullaccess` only for now) and returned.
- `apiKeys.validate({ apiKey })` → `{ success }`; `apiKeys.revoke({ id })` for the user's own key.
- Our web UI gets a page "Kunci API" (list, create, revoke) so a user can also paste a key in the app.

## Data

One plugin database (the starter's `Db`), tables prefixed `kp_`, migrations `keepit_NNNN_<what>`. Every table that
holds user data has `user_id` (child tables reach it through their parent); a record of another user answers 404,
except through list collaboration (phase 3). IDs are random strings (22 base62 characters) made in the Worker.

| Table | Holds |
|---|---|
| `kp_api_keys` | key id, hash, name, scopes, created, last used |
| `kp_bookmarks` | type, title, note, summary, archived, favourited, source, statuses (tagging, summarization, embedding), created/modified |
| `kp_links` | per link bookmark: url (normalized for duplicates), metadata, crawl status, reader text, asset ids |
| `kp_texts` | per text bookmark: text, source url |
| `kp_assets` | id, user, bookmark (nullable until attached), type (`bookmarkAsset`, `bannerImage`, `screenshot`, ...), R2 key, content type, size, file name |
| `kp_tags`, `kp_bookmark_tags` | tag per user (unique name), link with `attached_by` |
| `kp_lists`, `kp_list_items` | lists (manual/smart, parent, icon, public), items |
| `kp_list_members`, `kp_list_invites` | phase 3 |
| `kp_highlights`, `kp_reading_progress` | phase 2 |
| `kp_prompts`, `kp_user_settings` | per user |
| `kp_search` | FTS5 (`tokenize = 'unicode61 remove_diacritics 2'`), own text (no `content=`), kept in step in the same write |
| `kp_jobs` | background work: crawl, tag, summarize, embed, delete R2 objects |
| `kp_rate` | rowless: rate limits per user and per IP |

- Asset bytes live in **R2** (binding `FILES`); the row is written in the same `write(...)` that accepts the upload; an
  asset not attached to a bookmark within 24 hours is deleted by a job. Deleting a bookmark or an account queues the
  deletion of its R2 objects (`userDeleted` hook for accounts).
- Limits: upload 50 MB (images and PDFs only in phase 1), text 100 000 chars, note 50 000, title 1 000.

## Background work

- All of it goes through `kp_jobs` and the Durable Object `alarm` (the plugin owns it), with `steps(...)` methods: the
  network call happens between locked writes, never inside `write(...)`.
- **Crawl** (phase 1 basic, phase 2 reader): fetch the URL (redirect limit, size limit, timeout, http(s) only, refuse
  private addresses), read metadata with HTMLRewriter (title, description, `og:image`, favicon, author, publisher,
  dates), store the banner image in R2. Phase 2 adds the reader view (`htmlContent`): Readability-like extraction if the
  bundle stays under the release's 3 MB check, else our own HTMLRewriter extraction; the HTML is sanitized before it is
  stored. `crawlStatus` pending → success|failure. JavaScript-only pages get metadata only (Browser Rendering is out of
  scope unless asked).
- **AI** (phase 4): Workers AI for tagging (with the user's `prompts`, `tagStyle`, `curatedTagIds`,
  `inferredTagLang`), summaries (`summarizeBookmark`, and automatic when enabled), image description and PDF text
  (`toMarkdown`). `clientConfig.inference.isConfigured` follows the admin setting.
- **Semantic search** (phase 4): Workers AI embeddings into Vectorize (`VECTORS`), `searchMode` `semantic`/`hybrid`.

## `config.clientConfig`

Fixed answer, built from settings: `publicUrl` (request origin), `demoMode: false`, `auth { disableSignups,
disablePasswordAuth: false, oauthAutoRedirect: false }`, `turnstile: null`, `inference { isConfigured, inferredTagLang,
enableAutoTagging, enableAutoSummarization }`, `chat { enabled: false }`, `search { semanticSearchEnabled, warmOnFocus:
false }`, `stripe { isConfigured: false }`, `crawler { videoDownloadOnDemand: false }`, `revenueCat { isConfigured:
false, purchasePlatforms: [] }`, plus any other field the reference's `zClientConfigSchema` requires at the time, with
the "off" value.

## Web UI (starter SPA)

Indonesian, small: starter admin pages (users, settings, backup), "Kunci API", and a plain bookmark page (list,
add a link, search, open) so the server is usable without the app. Phase 1 has "Kunci API" and a short "Cara pakai
dengan aplikasi Karakeep" help page (`links`); the bookmark page comes in phase 2. `home` and `notes` are disabled.

## Keeping up

- `docs/keepit/COMPAT.md` (phase 1) records the reference commit and app version we match, and a table of every
  procedure the app calls with our status. A script `scripts/keepit-compat.ts` (project-only) lists procedure names
  from a reference checkout's `apps/mobile` and `packages/shared-react/hooks` and diffs them with our router.
- Before each release: refresh the reference (`opensrc remove karakeep-app/karakeep && opensrc path ...`), run the
  script, read the changed shapes.

## Reuse

| Piece | Take from |
|---|---|
| Bearer token lookup, hashed tokens | `main`: `src/features/mcp/tokens.ts` (approach), `auth/server.ts` (`verifyPassword`, attempt keys, `activeAccount`) |
| Email login | `main`: `login: 'email'`; `usecase/ulaslink` for a project that uses it |
| R2 files, ownership, `userDeleted` | `usecase/absensi`: `src/features/files/server.ts`; `usecase/ai-agent-meal-helper` (`upload` routes, `userDeleted`) |
| Jobs table, alarm, `steps(...)`, crawl with limits and robots, HTMLRewriter text | `usecase/feedback`: `jobs.ts`, `crawl.ts`, `web.ts` |
| FTS5 table and search helpers | `usecase/ruangtim`: `search-schema.ts`, `search.ts`; `usecase/mailbox` (FTS on mail) |
| Workers AI + Vectorize with a test double | `usecase/feedback`: `vectors.ts`, `semantic.ts`, `installer.json` |
| Rate limit per caller | `usecase/event`: `allowed`/`tooMany` in `http.ts`; `usecase/feedback` `rate.ts` |
| Sanitizing HTML/Markdown | `usecase/donations`: `sanitize.ts`; `usecase/lms` `markdown.ts` |

## Decisions

| Topic | Decision |
|---|---|
| Licence | Own implementation of the protocol; no Karakeep code, text, or assets; name "Keepit". |
| Server library | `@trpc/server` v11 + `superjson`, no zod; parsers are our `contract.ts` functions. |
| Paths | Two plugins for two `serverApi` prefixes (`/api/trpc`, `/api/assets`); no `main` change for now. |
| Login | `login: 'email'`; API keys from `apiKeys.exchange` and the "Kunci API" page. |
| Storage | One `Db` (SQLite in the Durable Object) for all users; bytes in R2. Fine for a person, family, or small team (10 GB DO limit). |
| Search | FTS5 + our parser of the query language; Vectorize later. |
| Not supported | Video download, full-page archive, PDF of a page, screenshots (no Browser Rendering), subscriptions, RSS/webhooks/rules/import until asked. |
| Language | tRPC error messages in English (app text); web UI and REST errors of our own pages in Indonesian. |

## Open questions

- Readability in the bundle (phase 2): measure `linkedom` + a Readability port against the 3 MB release check before
  choosing.
- Signups: off by default (`disableSignups: true`, admin creates accounts) unless the user wants public signup.
- Browser Rendering for screenshots and JS pages: only if the user accepts its cost.
