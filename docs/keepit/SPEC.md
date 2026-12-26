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
  2026-12-06 with `opensrc path karakeep-app/karakeep`; mobile app version 1.16.0, `apps/mobile/app.config.js`; 1.17.0
  compared since, see COMPAT.md). Useful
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
- Errors are `TRPCError` codes the app reacts to: `UNAUTHORIZED` (bad/no key; the message must be exactly
  `UNAUTHORIZED`, tRPC's default, because the app compares the text too), `NOT_FOUND` (also for
  records the user may not see), `BAD_REQUEST`, `FORBIDDEN`, `PRECONDITION_FAILED`, `TOO_MANY_REQUESTS`,
  `SERVICE_UNAVAILABLE` (during a backup), `INTERNAL_SERVER_ERROR`. Messages are
  in English inside the tRPC layer (the app shows them; it is an English app). Our own web UI stays Indonesian.
- REST endpoints the app calls besides tRPC:
  - `GET /api/health` → `{ status: "ok", message }` (public).
  - `GET /api/version` → the starter's existing answer already has `version` (the app shows it). Nothing to add.
  - `POST /api/assets` (multipart, field `file` or `image`, Bearer) → `{ assetId, contentType, size, fileName }`.
  - `GET /api/assets/:id` (Bearer, owner only) → the bytes, with `Content-Type`, `Content-Length`, and `Range`; sent with
    `nosniff` and a `sandbox` CSP.

### Starter paths and checks

- The starter refuses writes outside a `serverApi` prefix without a same-site `Origin` (`src/index.tsx`), and wants a
  session on every other `/api/**`. The app sends neither. So `/api/trpc` and `/api/assets` are `serverApi` prefixes,
  where our routes check the Bearer key themselves.
- One plugin, `keepit`: `serverApi: { prefix: '/api/keepit-app', rootPaths: ['api/trpc', 'api/assets'] }`. The starter
  serves `/api/trpc/x` as `/api/keepit-app/api/trpc/x` and `/api/assets/x` as `/api/keepit-app/api/assets/x`. The tRPC
  adapter's `endpoint` is therefore the rewritten path. `cors` stays off until the browser extension (phase 5).
- Route files, under `keepit/routes/api/`: `keepit-app/api/trpc/[procedures].ts` (one segment holds the comma-joined
  names), `keepit-app/api/assets/index.ts` (POST, `upload = { maxSize }`), `keepit-app/api/assets/[id].ts` (GET), and
  `health.ts` with `access = 'public'`.
- Our own web UI's routes sit under `/api/keepit/...`, outside the prefix, so the starter checks their session. Files have
  a second address there, `/api/keepit/assets/:id`, with the same headers, except that a PDF has no `sandbox` CSP: a
  browser does not open a sandboxed PDF.

## Procedures

What the mobile app calls (directly, and through the `shared-react` hooks it imports), with the phase that builds it.
Anything else the app might call answers `NOT_FOUND` (tRPC's default for an unknown procedure).

| Router | Procedures | Phase |
|---|---|---|
| `config` | `clientConfig` | 0 |
| `apiKeys` | `exchange`, `validate`, `revoke` | 1 |
| `users` | `whoami` | 0 |
| `users` | `settings`, `updateSettings`, `stats`, `deleteAccount` | 1 (the Lists tab reads `stats`) |
| `bookmarks` | `createBookmark`, `updateBookmark`, `deleteBookmark`, `getBookmark`, `getBookmarks`, `searchBookmarks`, `updateTags`, `recrawlBookmark` | 1 |
| `bookmarks` | `getReadingProgress`, `updateReadingProgress` | 2a |
| `bookmarks` | `summarizeBookmark` | 4a |
| `bookmarks` | `preserveOfflineCopy`, `preserveVideo` | answer `BAD_REQUEST` ("not supported on this server"); the app hides video through `clientConfig` |
| `tags` | `list`, `get`, `create`, `update`, `delete` | 1 |
| `lists` | `list`, `get`, `create`, `edit`, `delete`, `addToList`, `removeFromList`, `getListsOfBookmark`, `stats` | 1 (smart lists 2a) |
| `lists` | `getCollaborators`, `addCollaborator`, `removeCollaborator`, `updateCollaboratorRole`, `getPendingInvitations`, `acceptInvitation`, `declineInvitation`, `revokeInvitation`, `leaveList` | 3 |
| `highlights` | `getForBookmark`, `getAll`, `create`, `update`, `delete` | 2a |
| `prompts` | `list`, `create`, `update`, `delete` | 4a |
| `subscriptions` | `getSubscriptionStatus`, `getQuotaUsage`, `syncWithRevenueCat` | 1, as stubs: no tier, no quota; `syncWithRevenueCat` answers `PRECONDITION_FAILED` |

**Stubs.** A screen in use may call a procedure whose feature comes later. It answers an empty result of the right shape
(after the usual key and ownership checks), never `NOT_FOUND`. Only `subscriptions` is left.

Shapes (from `packages/shared/types`, rewritten by us in `contract.ts`):

- **Bookmark**: `id, createdAt, modifiedAt, title, archived, favourited, taggingStatus, summarizationStatus,
  embeddingStatus, note, summary, source, userId, tags[{id,name,attachedBy:'ai'|'human'}], assets[{id,assetType,
  fileName,size}], content`. `content` is one of `link` (`url, title, description, imageUrl, imageAssetId,
  screenshotAssetId, favicon, htmlContent, crawledAt, crawlStatus, author, publisher, datePublished, ...`), `text`
  (`text, sourceUrl`), `asset` (`assetType:'image'|'pdf', assetId, fileName, sourceUrl, size, content`).
  `htmlContent` is only filled by `getBookmark` with `includeContent: true`. Lists and searches always answer it `null`:
  the app never asks for it there, and a page of 100 articles would be too large.
- **Statuses**: the app polls a bookmark every second while `taggingStatus`, `summarizationStatus`, or `crawlStatus` is
  `pending`. So a status is `pending` only while a job for it exists, and every job ends in `success` or `failure` (a
  crawl that runs out of retries is `failure`). `embeddingStatus` is not polled; the AI statuses follow "AI" and
  "Semantic search" below.
- **createBookmark** input: `type` link/text/asset plus optional `title, archived, favourited, note, summary,
  createdAt, source`. Output: the bookmark plus `alreadyExists`. URLs: http(s) only. Saving a link the user already has
  makes no second bookmark: the first one moves to the top, leaves the archive, and takes only the fields that were sent.
  From the sources `import` and `rss` it stays as it is. A link without a title of its own shows its URL as
  `content.title` until it is crawled. A new URL in `updateBookmark` drops what was read from the old page and reads
  the new one.
- **getBookmarks**: filters `archived, favourited, tagId, listId, limit (≤100, default 20), cursor {createdAt, id},
  sortOrder asc|desc, includeContent` → `{ bookmarks, nextCursor }`.
- **searchBookmarks**: `text, limit, cursor {ver:1, offset}, sortOrder (relevance default), searchMode` →
  `{ bookmarks, nextCursor }`. `semantic` and `hybrid`: "Semantic search" below; they answer `BAD_REQUEST` while
  `search.semanticSearchEnabled` is false (`hybrid` with only filters works always).
- **updateTags**: `attach`/`detach` of `{tagId?|tagName?, attachedBy}` → `{ attached: ids, detached: ids }`. Tag names
  are trimmed and lose leading `#`; unique per user.
- **Tag list**: `nameContains, ids, attachedBy, sortBy name|usage|relevance, cursor {page}, limit` →
  `{ tags[{id,name,numBookmarks,numBookmarksByAttachedType}], nextCursor }`.
- **List**: `id, name, description, icon (emoji), parentId, type manual|smart, query, public, hasCollaborators,
  userRole owner|editor|viewer|public`. Smart lists hold a search query with no free text
  (`BAD_REQUEST` otherwise) and fill themselves: adding or removing a bookmark answers `BAD_REQUEST`. The query is
  read each time the list is opened. A list keeps its type. `edit` with `public: true` answers `BAD_REQUEST` ("Public lists are not
  supported on this server"): the app would share `/public/lists/:id`, a page we do not have. `public` is always false.
- **Highlight**: `id, bookmarkId, userId, createdAt, startOffset, endOffset, color yellow|red|green|blue, text, prefix,
  suffix, note`; `getAll` adds `bookmark {title,url}` and pages by `{createdAt,id}`.
- **User settings**: `bookmarkClickAction, archiveDisplayBehaviour, timezone, backupsEnabled, backupsFrequency,
  backupsRetentionDays, readerFontSize, readerLineHeight, readerFontFamily, autoTaggingEnabled,
  autoSummarizationEnabled, tagStyle, curatedTagIds, inferredTagLang`. We store and return them all; backups fields
  are stored but do nothing (the starter's admin backup covers the server).
- **whoami**: `{ id, name, email, image, localUser: true }`. IDs are strings everywhere (our integer user id as text).

## Shared lists

A list is shared by inviting an account of this server by email. The app has the screens; our web UI has none.

| | Owner | Editor | Viewer |
|---|---|---|---|
| See the list, its bookmarks, their files and articles | yes | yes | yes |
| Add a bookmark of their own; take out anybody's | yes | yes | `FORBIDDEN` |
| Change or delete the list, invite, change roles, take a member out | yes | `FORBIDDEN` | `FORBIDDEN` |
| Leave | `BAD_REQUEST` | yes | yes |

- Manual lists only. Lists inside a shared list are not shared; a member sees `parentId: null`. To anybody else the list
  answers `NOT_FOUND`, also while an invitation is open or declined.
- A bookmark stays its owner's. Others see it without the note, `archived`, and `favourited` (false for them, and the
  filters go by that value); tags and summary show. Highlights show without their note. The reading position is each
  reader's own. Everything that changes a bookmark, and making a highlight, is the owner's: `FORBIDDEN` to who sees it.
- Search, tags, stats, smart lists, and `list:` only know the user's own bookmarks and lists.
- A member who leaves, is taken out, or whose account goes takes their bookmarks out of the list (a trigger).
- Emails are for the list's owner, and the inviter's for the invited person. An account without a name shows the part of
  its email before the @. The name of somebody who has not accepted is "Invited".
- **No email is sent** (the app says "sent"): the invitation is in the invited person's Lists tab. A declined one may be
  sent again. At most 20 invitations per person in 15 minutes, since the answer tells whether an email has an account.

## Search language

`searchBookmarks` and smart lists take Karakeep's query language: free text plus qualifiers `is:fav|archived|tagged|
inlist|link|text|media|broken`, `has:notes|highlights`, `#tag`/`tag:`, `list:`, `url:`, `title:`, `source:`, `after:`,
`before:`, `age:`, `feed:`, negation with `-` or `!`, `and`/`or` and parentheses. An unknown qualifier value is plain
text. We write our own parser to the same
behaviour; `searchQueryParser.test.ts` in the reference lists the cases to match (we write our own tests from them).
Free text goes to FTS5; qualifiers become SQL.

- A query that is still being typed is never an error: what does not parse is plain text. A query holds at most 30
  qualifiers (SQLite in a Durable Object takes 100 parameters).
- Every word must be there, each as the start of a word ("kop" finds "kopi"); a quoted phrase as it stands. Words are
  joined whatever stands between them: `and`/`or` combine qualifiers only, left to right, without precedence.
- Relevance weighs title, tags, address, and the rest (note, summary, text, description, author, publisher) 10, 5, 2, 1.
- `is:broken` finds links whose page could not be read; `-is:broken` those that were read. `-url:` finds only bookmarks
  that have another address. `feed:` matches nothing.
- `list:` also takes smart lists. Lists that name each other in a circle end as empty.
- Our SQL uses no `LIKE` with a user's text: a Durable Object refuses patterns over 50 bytes.
- `-list:` with a name the user has no list for matches everything (the reference matches nothing).

## Accounts and API keys

- Accounts are starter accounts with **`login: 'email'`** (`src/project/config.ts`): the app's login form asks for an
  email, and lists share by email. Migration adds `users.email` (`after: ['auth']`, as the starter's comment says).
- Public signup is closed for good (2026-12-26, the user): `src/project/settings.overrides.ts` hides `auth.publicSignup`, so
  a value saved before does not count. Signup proves no address, and lists are shared by address. Only admins add people,
  on `/admin/users`. `disableSignups` is therefore always true; the app shows its "Sign up" all the same, which opens
  `/signup` in a browser and ends on `/login`, where a line says to ask the admin (`authScreens` in `config.ts`).
- `apiKeys.exchange({ keyName, email, password })`: checks the password like the starter's login, with the same attempt
  counters as the web login (`reserveAttemptKeys`/`clearAttemptKeys`, `activeAccount`, `verifyPassword` from
  `auth/server.ts`), so using both gives no extra tries. An account that must change its password first gets `FORBIDDEN`
  with that explanation. Otherwise it creates a key and returns `{ id, name, key, createdAt, scopes }`.
- A key is `kp_<keyId>_<secret>` (22 and 43 base62 characters); we store `keyId` and an HMAC-SHA-256 of both under
  `AUTH_PEPPER`, never the secret. Each request looks the key up by `keyId` once and compares in constant time. A key is
  dead while its account is disabled or must change its password (an admin reset it), and gone with a deleted account.
  `scopes` is stored (`fullaccess` only for now) and returned. `last_used_at` is written at most once a day per key.
- `apiKeys.validate({ apiKey })` → `{ success: true }`, or throws `UNAUTHORIZED` for a bad key (never `success: false`);
  limited per IP.
- `apiKeys.revoke({ id })` over tRPC revokes only the key that makes the call (the app does this on sign-out); any other
  id answers `FORBIDDEN`. The "Kunci API" page, with a session, revokes any key of the user.
- `users.deleteAccount({ password })` checks the password (same attempt limit as login; a wrong one answers `UNAUTHORIZED`
  with the message "Wrong password.", since the bare message would sign the app out), deletes the account, then its R2
  objects. An admin is refused with `FORBIDDEN`, like the starter, which does not let admins delete themselves.
- Our web UI gets a page "Kunci API" (list, create, revoke) so a user can also paste a key in the app.

## Data

One plugin database (the starter's `Db`), tables prefixed `kp_`, migrations `keepit_NNNN_<what>`, each
table in the migration of the feature that needs it. Every table that
holds user data has `user_id` (child tables reach it through their parent); a record of another user answers 404,
except through a shared list (`access.ts` decides). IDs are random strings (22 base62 characters) made in the Worker.

| Table | Holds |
|---|---|
| `kp_api_keys` | key id, hash, name, scopes, created, last used |
| `kp_bookmarks` | type, title, note, summary, archived, favourited, source, statuses (tagging, summarization, embedding), created/modified |
| `kp_links` | per link bookmark: url as typed, `url_key` (normalized, for duplicates), metadata, crawl status, reader text, asset ids |
| `kp_texts` | per text bookmark: text, source url |
| `kp_assets` | id, user, bookmark (nullable until attached), type (`bookmarkAsset`, `bannerImage`, `screenshot`, ...), R2 key, content type, size, file name |
| `kp_asset_texts` | per file bookmark: a PDF's text or a picture's description, for the search index; empty when it says nothing |
| `kp_tags`, `kp_bookmark_tags` | tag per user (unique name), link with `attached_by` |
| `kp_lists`, `kp_list_items` | lists (parent, icon; a `query` makes it a smart one), items of manual lists |
| `kp_articles` | per link: the article as HTML and as text (at most 200 000 characters, for the search index), apart from `kp_links` so that lists of bookmarks never read it |
| `kp_list_members`, `kp_list_invites` | who a list is shared with and their role (a row is access); invitations, open or declined (never access) |
| `kp_highlights`, `kp_reading_progress` | marked passages; per user and link, where reading stopped |
| `kp_prompts`, `kp_user_settings` | per user |
| `kp_search`, `kp_search_docs` | FTS5 (`tokenize = 'unicode61 remove_diacritics 2'`), own text (no `content=`), kept in step in the same write; the second table gives each bookmark the number FTS5 needs, which survives a restored backup |
| `kp_jobs` | background work: `kind`, `ref`, when to run, attempts. Kinds: `crawl`, `render` (a page for the browser), `import` (one row: when the next imported link is read), `delete_object`, `orphan`; `ai` (one bookmark for the model), `ai_backlog` (one row: when the next older bookmark is looked at); `embed` (one row: the next missing vectors), `delete_vector` |
| `kp_ai_days` | how often the model was asked today (UTC), whether Cloudflare refused more, the last error; no user data |
| `kp_render_days` | how many pages the browser opened today (UTC), for the daily limit; no user data |
| `kp_rate` | rowless: rate limits per user and per IP |

- Asset bytes live in **R2** (binding `FILES`), under `<userId>/<assetId>`. Upload order, in the Worker: check the key,
  type, and size; put the object; write the row through an RPC method; if that write fails, delete the object. R2 is
  never called inside `write(...)`. The type comes from the file's first bytes (JPEG, PNG, GIF, WebP, PDF), never from what the
  sender says. An asset not attached to a bookmark within 24 hours is deleted by a job. A trigger on `kp_assets` queues
  the deletion of the R2 object of every row that goes, however it goes. Deleting an account deletes everything under `<userId>/` (its rows are
  gone by then): the `userDeleted` hook when an admin does it, the same function when the user does.
- The starter's backup does not hold the R2 files; a note on the admin Backup page says so.
- Limits: upload 20 MB (images and PDFs only in phase 1), text 100 000 chars, note 50 000, title 1 000. Parsing a
  multipart body holds it in the Worker's 128 MB of memory; raise the upload limit only after measuring.
- `htmlContent` is stored up to 1 MB (UTF-8, after sanitizing), because a SQLite row in a Durable Object holds 2 MB at
  most. A longer article keeps its metadata and has no reader view.

## Background work

- All of it goes through `kp_jobs` and the Durable Object `alarm` (the plugin owns it), set to the earliest job after every
  write: the network call happens between locked steps (`ctx.write`), never inside one. The deletion of R2 objects is
  repeated until it works, at most a day apart.
- **Crawl** (phase 1 basic, phase 2 reader): for a new link, a changed URL, and `recrawlBookmark`. Fetch the URL (redirect limit, size limit, timeout, http(s) only, refuse
  private addresses), read metadata with HTMLRewriter (title, description, `og:image`, favicon, author, publisher,
  dates), store the banner image in R2. Then the reader view (`htmlContent`):
  Mozilla's Readability on linkedom's DOM. `crawlStatus` pending → success|failure.
  - Limits: 10 seconds in all, 5 redirects (the address is checked at each), HTML 2 MB, image 5 MB, three links at once
    (the free plan allows 50 subrequests per invocation).
  - Network trouble, 408, 429, and 5xx are tried again after 10 and 60 seconds; other 4xx fail at once. The waits are
    short because the app keeps asking while a link is pending.
  - A link to a picture uses it as its preview; a link to a PDF gets its file name as title. When the preview cannot be
    stored, its address is used. A title of the user's own is never replaced.
  - The article is looked for after the link is stored as `success`, while its job still exists: this takes computing
    time, and if Cloudflare stops the object there, only the reader view is missing. Pages of over 3000 elements that do
    not look like an article (front pages) are skipped; under 100 characters of text there is no article.
  - The article is written again from a list of allowed elements and attributes (`article.ts`), since the app puts it in
    a page as it is: no scripts, styles, frames, drawings, or event handlers; links are public http(s) or `mailto:`,
    pictures public http(s) (also from the attributes of lazy loading).
  - A later read that finds no article keeps the earlier one. A changed URL drops the article and the reading position;
    highlights stay.
  - A result is dropped when the bookmark is gone or has another URL by then.
- **Rendering fallback** (`render.ts`, off by default): some pages need JavaScript or refuse a plain fetch. Admin settings
  pick who renders them (`off` or `cloudflare`; `camofox` later) and how many pages a day (50 to start, all users
  together, per UTC day).
  - The plain fetch always goes first. The browser is used once per crawl, when the site refuses (401, 403, 406, 429),
    when the retries are used up, or when the page shows under 200 letters. Never for 404 or 410, for files, or for links
    that wait from an import; "refresh" in the app does use it for those.
  - It returns the page's HTML (at most 2 MB), which takes the same path as a fetched page. When it fails, or the daily
    limit is reached, the result of the plain fetch stands. A link that could not be read stays `pending` until then.
  - One page at a time, at least 10 seconds apart, 30 seconds each. A page is counted before the browser is called: one
    that is stopped halfway has cost its time too.
  - `cloudflare`: Browser Run through the `BROWSER` binding, `quickAction('content', ...)`; no server, token, or
    Puppeteer. It needs a `compatibility_date` of 2026-03-24 or later. Free plan (read 2026-12-22): 10 minutes of
    browser time a day, one quick action every 10 seconds, 429 beyond. The paid plan bills what goes beyond its allowance.
    Wrangler's local binding has no `quickAction`: locally every rendering fails and the first result stands.
  - `camofox` (not built): a camofox-browser server the admin runs (github.com/jo-inc/camofox-browser, MIT: a REST API
    over an anti-detect Firefox). Settings: address (https) and access key (a secret setting; the server's
    `CAMOFOX_ACCESS_KEY`, sent as `Authorization: Bearer`). Its API, read from the source of v1.19.0:
    `POST /tabs` `{userId, sessionKey, url}` → `{tabId, url, httpStatus, navigationOk}` (answers after navigating);
    `POST /tabs/:id/wait` `{userId, timeout, waitForNetwork}` → `{ok, ready}`; `POST /tabs/:id/evaluate`
    `{userId, expression, timeoutMs}` → `{ok, result}` (we ask for `document.documentElement.outerHTML`);
    `DELETE /sessions/:userId` closes everything. A new random `userId` per page keeps cookies apart, and the session is
    always closed. Another project of the same name (redf0x1) has a different API: we target one, and note the version
    tested in COMPAT.md. That server opens addresses users save and only checks their scheme, so it must not reach the
    admin's private network; it also reports crashes to its makers, with the site's name, unless
    `CAMOFOX_CRASH_REPORT_ENABLED=false`. The help text says both.
- **AI** (`ai.ts`, `model.ts`): tags and summaries from Workers AI. Off until an admin
  turns it on; `clientConfig.inference` follows that setting. A user turns either off in the app; not chosen means on.
  - One model, a constant: `@cf/google/gemma-4-26b-a4b-it`, with thinking off. `model.ts` alone touches the binding, so
    another provider would go there. One call gives tags and summary together, from the first 8000 characters.
  - When: after a page was read (a refresh too), and when a note is made. While the page waits for the browser, so does
    the model. Pages with neither an article nor a description are not asked about. Imported links and bookmarks from
    before the AI was on wait until an admin starts them on the page "AI" (`/admin/keepit/ai`): one at a time, the
    newest first, at most 80% of the day's limit; whoever turned tagging off is left out.
  - Tags: at most 5, 50 characters each. A tag that differs only in case, spaces, `-` or `_` is used again; a new one gets
    the user's `tagStyle`. The model's own earlier tags are replaced, tags attached by hand never. With `curatedTagIds`,
    nothing else is accepted.
  - Summaries: automatic for articles from 1000 characters on, when there is none yet. `summarizeBookmark` always makes a
    new one, for the owner only. The language is `inferredTagLang`, else Indonesian.
  - `prompts`: a user's own rules, at most 20 of 500 characters; one that is not enabled is not used. `images` rules are
    for pictures, `text` rules for everything else.
  - Limit: calls per UTC day for all users (1000 to start; 16 real calls took 116.5 neurons, about 7 each, and
    10 000 a day are free).
    Past it, or when Cloudflare says the free neurons are used up, a bookmark has no status and its job runs after
    midnight UTC; `summarizeBookmark` answers `TOO_MANY_REQUESTS`. Other errors are tried three times, then `failure`.
  - Privacy and safety: the private note and what follows `?` in an address are never sent. A page may try to instruct the
    model, so its answer is only read as short tags and a plain text of at most 1000 characters without links.
- **Images and PDFs** (`ai.ts`): follow the same switch, day's limit, and button for older bookmarks. Files are opened one
  after the other, outside the write lock.
  - A picture goes to the model as a data URI; one call gives tags and a description with the words that can be read in it.
    GIFs and pictures over 8 MB are left alone.
  - A PDF's text comes from `env.AI.toMarkdown` (no neurons, not counted as a call) and is stored first, at most 200 000
    characters, so that a retry does not convert it again. Then it is tagged and summarized like an article. A scan
    without text is left alone.
- **Semantic search** (`vectors.ts`): one vector per bookmark in Vectorize (`VECTORS`, index `keepit-vectors`: 256
  dimensions, cosine), from `@cf/google/embeddinggemma-2`. Follows the switch of the AI, not the limit of calls: a
  bookmark costs far less than one neuron. Vectorize's free plan holds 5 million dimensions per account, about 19 500
  bookmarks, shared with other apps.
  - Text: title, tags, description, summary, and the first 4000 characters. Never the private note, so only a search by
    words finds that. The vector's id is the bookmark's, its namespace the user's.
  - `indexBookmark` clears `embedding_status`. `afterWrite` and the alarm queue one `embed` job when any is missing, 30
    seconds later: 20 bookmarks a round, older and imported ones too. Failures are tried again with growing pauses, at
    most an hour, and shown on the page "AI"; without neurons it goes on tomorrow.
  - A trigger queues `delete_vector` for a deleted bookmark that may have one (`has_vector`).
  - Searching: the Worker embeds the question (the last 50 are remembered) and asks Vectorize for 100 hits; those under
    the score `SCORE_MIN` are dropped. The Durable Object keeps the user's own that pass the filters. `hybrid` fuses them
    with the first 100 by words (reciprocal rank). When the model or Vectorize fails, `hybrid` answers by words and
    `semantic` answers `BAD_GATEWAY`. Our own web page searches by words only.
  - A restored backup says its vectors exist, but another Worker's index is empty: the button "Bangun ulang indeks".

## Import

On our web UI (`/app/import`), a user uploads a browser bookmark file (Netscape HTML) or a Karakeep export (JSON).

- The browser parses the file (`import-file.ts`) and sends the lists first, then batches of at most 100 bookmarks and
  400 KB, since JSON requests end at 512 KB. An address that is in the file twice is sent once, with the tags and lists of
  both. A list with the same name and parent is used again; a smart list with a query we refuse is reported. Each batch is one write and answers how many were added, already there, or refused (not http(s), too long).
- Kept: URL or text, title, note, tags, archived, created date, and lists with their parents (Netscape folders become
  lists). `source` is `import`. A URL the user already has is not duplicated: tags and lists are added to it, so
  importing the same file twice changes nothing. A text is the same when its date and content are. An import that was cut
  off is repeated with the same file.
- A Karakeep export holds no images, PDFs, or highlights; the page says so before the upload.
- Imported links are read one every 45 seconds, 1920 a day; links saved by hand are read at once. Storing or reading one
  bookmark writes about 17 rows, and the free plan has 100 000 a day: the page warns above 3000 bookmarks in one file.
- A link that waits has `crawl_status` `success` and no `crawled_at`: with `pending`, or with both empty, the app would
  keep asking for it. Its title from the file shows meanwhile.
- Other formats (Pocket, Linkwarden, Omnivore, ...) only when asked.

## `config.clientConfig`

Fixed answer, built from settings: `publicUrl` and `publicApiUrl` (`<origin>` and `<origin>/api`), no `demoMode` (it is
an object or absent, never `false`), `auth { disableSignups, disablePasswordAuth: false, oauthAutoRedirect: false }`,
`turnstile: null`, `inference { isConfigured, inferredTagLang, enableAutoTagging, enableAutoSummarization }`, `chat {
enabled: false }`, `search { semanticSearchEnabled, warmOnFocus: false }`, `stripe { isConfigured: false }`, `crawler {
videoDownloadOnDemand: false }`, `revenueCat { isConfigured: false, purchasePlatforms: [] }`, `legal: {}`,
`problemReports { enabled: false }`, `disableNewReleaseCheck: true`, plus any other field the reference's
`zClientConfigSchema` requires at the time, with the "off" value.

## Web UI (starter SPA)

Indonesian, small: starter admin pages (users, settings, backup), "Kunci API", and a plain bookmark page (list,
add a link, search, open) so the server is usable without the app. Phase 1 has a short landing page (`/`), `/app` with the
server address and the steps to connect the app (no separate help page), and "Kunci API". Phase 2 adds "Bookmark" (the search
language of the app; a link opens its site, a note a drawer, a file itself) and "Impor". Reading, editing, and lists stay
in the app. `notes` is disabled. `home` stays for its admin dashboard; `replace` in `src/project/config.ts` gives `/` and
`/app` to our plugin. `/app` and `/admin` show one menu (`areas: 'combined'`): the admin pages stand under "Pengelolaan", for
admins only, and the dashboard is left out of it.

## Keeping up

- `docs/keepit/COMPAT.md` records the reference and app version we match, and a table of every
  procedure the app calls with our status. A script `scripts/keepit-compat.ts` (project-only) lists procedure names
  from a reference checkout's `apps/mobile` and the `packages/shared-react` code it imports, and diffs them with that
  table; a test compares the table with our router.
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
| Paths | One plugin; `serverApi.rootPaths` claims `/api/trpc` and `/api/assets`. |
| Public lists | Refused until asked (the app would share a page we do not have). |
| Upload limit | 20 MB to start (2026-12-22, the user). |
| Home | Stays on the branch `usecase/keepit`. |
| Login | `login: 'email'`; API keys from `apiKeys.exchange` and the "Kunci API" page. |
| Storage | One `Db` (SQLite in the Durable Object) for all users; bytes in R2. Fine for a person, family, or small team (10 GB DO limit). |
| Search | FTS5 + our parser of the query language; by meaning with Vectorize when the AI is on. |
| Not supported | Video download, full-page archive, PDF of a page, screenshots, subscriptions, RSS/webhooks/rules until asked. |
| Import | Phase 2: Netscape HTML and Karakeep JSON (2026-12-22, the user). |
| Rendering | Optional fallback after the plain fetch, off by default: Cloudflare first (2026-12-22, the user), camofox-browser when the user's server is ready. |
| Language | tRPC error messages in English (app text); web UI and REST errors of our own pages in Indonesian. |

## Open questions

- Phase 4b on a deployed Worker: whether the model takes a picture as a data URI (Cloudflare's page for it does not say),
  and whether `SCORE_MIN` (0.3, a guess) separates what fits from what does not.
