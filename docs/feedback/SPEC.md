# Feedback: spec

Branch `usecase/feedback`, Worker `feedback` (class `FeedbackDb`). Customer support and product feedback for the
SaaS products of one team: a widget inside each product (AI answers, help articles, feedback), one shared Inbox where
people take over from the AI, a public portal per product (feedback boards with votes, roadmap, changelog, help
center), and MCP tools for AI apps. Built on the starter as one plugin, `src/features/feedback/`. One deploy serves
several products; another team runs its own deploy.

**The product idea follows FeedLog** (github.com/linkcraftstudio/feedlog, read on 2 December 2026 at `main`: Nuxt 4,
PostgreSQL with pgvector, Mastra). The source is in `~/.opensrc/repos/github.com/linkcraftstudio/feedlog/main` on the
author's machine. The prototype of our version is `docs/feedback/prototype/index.html`.

## Licence boundary

FeedLog is MIT (© 2026 LinkCraft Studio). We rebuild it for our stack; its code is Vue and Postgres and does not carry
over. Where we adapt text from it (agent prompt rules, tool descriptions), the file says so in a header comment with
the MIT notice. Never use the name, logo, screenshots, or CDN images of FeedLog in the product.

## Reuse

Before building a piece, look for it in `main` and in the other `usecase/*` branches (`git grep <pattern> origin/usecase/<name>`).
Code on `main` is imported; code on another branch is copied with its approach (and its tests), never imported.

| Piece | Take from |
|---|---|
| Product logo upload and serving | `main`: `brand` plugin (`brand_assets` BLOB table, `upload` route, image checks in `brand/contract.ts`) |
| FTS5 table, triggers, search helpers | `usecase/ruangtim`: `src/features/ruangtim/search-schema.ts`, `search.ts`, `search.test.ts`. Backup and restore of FTS tables is already tested on `main` (`tests/backup-dump.test.ts`) |
| Sanitizing Markdown renderer | `usecase/lms`: `src/features/lms/markdown.ts` (markdown-it, `html: false`, images off, link check) |
| Rate limit per caller | `usecase/event`: `allowed` and `tooMany` in `src/features/event/http.ts`, `eventRateAllowed` in its `plugin.ts` |
| Slugs from titles | `usecase/cms`, `usecase/lms`, `usecase/event` (each `contract.ts`) |
| HMAC signing with WebCrypto | `main`: `src/features/auth/server.ts` |
| AI provider settings, OpenAI-compatible client | `usecase/ai-agent-meal-helper`: `src/features/ai/settings.ts` |
| WebSockets through the `fetch` hook, alarm jobs | `usecase/ruangtim` (`rt_jobs`) |

## Decisions

| Topic | Decision |
|---|---|
| Tenancy | **Several products per deploy, one team.** A product (`fb_products`) owns its boards, posts, articles, changelog, conversations, visitors, support rules, and widget. No organizations: every staff member works on every product. A different team is a different deploy. FeedLog's multi-org hosting is out of scope. |
| Product scope | Every root table (visitors, boards, posts, collections, articles, chunks, changelog, conversations, agent runs, rules, files, jobs) has `product_id`, and every query filters by it; indexes start with it. Child tables (visitor tokens, votes, comments, subscriptions, article votes, changelog links, messages) carry no `product_id`: they reach their product through their parent row. A record of another product answers like a missing one (404), the same rule as ownership. |
| Staff | Starter accounts. `admin` = Pengelola (everything, products included), `member` = Tim support (Inbox, feedback moderation, help articles, changelog drafts, on every product). Public signup stays hidden; admins create staff on the starter's users page. Per-product staff (`fb_product_members`) is not built; the tables leave room for it. |
| End users | **Not starter accounts.** A `fb_visitors` row per person **per product**: guest (anonymous token), or identified by that product through SSO. The same person in two products is two visitors; nothing links them. Visitors never sign in to `/app`. |
| Visitor identity | A random token kept in the browser's `localStorage` under a key per product (`fb:v:<slug>`; inside the widget iframe it is also partitioned per host site, which is what we want) and sent as the header `X-Feedback-Visitor`. Not a cookie: third-party iframe cookies are blocked by browsers. The browser makes the token (32 random bytes, base64url, 43 characters; the server refuses any other shape), so a retry after a lost first response reuses it and never makes a second guest. Stored as `SHA-256(product_id || ':' || token)` in `fb_visitor_tokens`, so the same string sent to another product hashes differently; a visitor may hold several tokens (one per browser, which is how an identified person uses a phone and a laptop). A token is created on the visitor's first write (message, vote, post, comment, helpful answer, or `identify`), never on a page view: until then the browser holds none and makes no call that needs one. A token of another product counts as no token (a new guest under its own hash). After `logout` or a deleted visitor the browser makes a fresh token. Because of that partitioning, a guest on the portal and the same person in the widget on the product's site are two visitors even on one domain; only SSO joins them. Browsers may clear iframe storage (Safari after about 7 days without a visit to the host); a guest then starts over, which is accepted. |
| SSO | Each product has its own secret (`fb_products.sso_secret`, encrypted with `SETTINGS_KEY` and bound to the product id, like the starter's secret settings). The product's server signs a short JWT (HS256, `exp` ≤ 10 minutes, `aud` = the product's slug, `sub`, `name`, `email`, optional `avatar`) with it. The widget passes it to `identify`; the server accepts only `alg` HS256, verifies the signature with WebCrypto against that product's secret, requires `aud` to match and `exp` to lie in the future and at most 10 minutes ahead, and binds the visitor to `(product_id, external_id = sub)`. Everything the guest made in the same browser moves to the identified visitor (claim) in one write: conversations, posts, and comments by updating their visitor id, votes and article votes by insert-or-ignore with the counts recomputed, and that browser's token (the guest row keeps `merged_into`). The 15-minute edit window therefore still works right after signing in; the identified visitor's tokens in other browsers stay. `logout` deletes the browser's token; its next write starts a new guest. |
| Domain | **One domain per deploy.** Products have no domain of their own: each product's portal lives under `/p/<slug>/`, and staff pages, portal, widget, and API all answer on that one host. No `Host` matching. Visitor API routes carry the slug: `/api/feedback/v/<slug>/...`. Staff API routes take `productId` in the body or query. |
| Slug | Fixed once the product is created: it is in visitors' storage keys, the install snippets on customers' sites, portal URLs, and API paths. The name and colour may change; the slug may not. |
| Widget | A loader script `/widget.js?p=<slug>`, generated by the server for that product with its launcher settings and widget domains written in (cached 5 minutes), adds a launcher button and an **iframe** of `/widget/<slug>` (a plugin client page) on the deploy's domain. Every call from inside the iframe is same-Origin, so the starter's browser checks stay as they are, and the loader itself makes no request to the API. The host page talks to the iframe only through `postMessage` (`open`, `close`, `identify`, `logout`, `page`, `unread`); each side checks `event.origin` (the iframe against the product's widget domains, the loader against the deploy's origin) and ignores other messages. `/widget/<slug>` answers with `Content-Security-Policy: frame-ancestors` from that product's widget domains (one origin per line; a wildcard subdomain such as `https://*.belugro.example` is allowed). A wildcard matches as CSP does: the same scheme, one or more labels before a dot, never the bare domain (`https://belugro.example` needs its own line) and never `evilbelugro.example`. One matcher serves the loader, the iframe's `postMessage` check, and the CSP header. No CORS, no `serverApi`. |
| Portal | Public SSR pages (`home` disabled; the plugin serves `/`, `/app`, and `/admin`, which redirects to `/app/produk`), per product: boards, post, roadmap, changelog, help center, with the product's name, logo, and colour. The main host's `/` lists the public products (or redirects when there is only one). Interactive parts (vote, comment, new post) are one client entry (`portal/entry.tsx`) that uses the product's visitor token. |
| Product settings | Starter settings are global, so per-product options live on the `fb_products` row (columns for what queries need, `settings JSON` validated by a contract schema with defaults for the rest) and are edited in the product workspace (`/app/produk/<slug>`). Global settings keep only what all products share (AI provider). |
| AI provider | Any OpenAI-compatible chat-completions API with tool calling, as in `usecase/ai-agent-meal-helper`. Global settings: base URL, API key, default model. A product may set its own model and turns its AI on or off. No Mastra, no SDK: a small tool loop over `fetch` with SSE. AI off or unset = every conversation goes to people. |
| Agent runtime | A second Durable Object class, `FeedbackAgent`, one per conversation (`idFromName('c:<id>')`). It runs the turn that `Db` started, streams events to the caller, and saves through `Db` RPC methods (each takes the write lock itself). Whether a turn runs is decided in `Db` (`fb_agent_runs`), never in `FeedbackAgent`, which keeps no data of its own. The model call never runs inside `Db` or inside a `write(...)`. |
| Search | SQLite FTS5 in `Db` (trigram tokenizer, which works for Indonesian and English without stemming; no branch uses it yet, and if the first migration shows the Durable Object lacks it, use `unicode61 remove_diacritics 2` as `usecase/ruangtim` does, with prefix instead of substring matches). FTS tables keep their own copy of the text (no `content=` option), written in the same synchronous block as their source row, so backups restore them as they are. Trigram matches only terms of 3 characters or more; a shorter query falls back to `LIKE` on titles. Help articles are split into chunks by heading for the agent. Semantic search (phase 5c, optional, off until an admin turns it on at `/admin/feedback/ai`): Workers AI (`@cf/google/embeddinggemma-2`, 256 dimensions) embeds each chunk into Vectorize (`VECTORS`, one vector per chunk id, metadata `product_id`) through the `vector_sync` job; the agent's search fuses it with FTS by reciprocal rank and keeps to FTS when it fails. |
| Realtime | Staff Inbox: one WebSocket per tab to `Db` through the plugin's `fetch` hook (tag `feedback`, plus `staff`). Widget: a WebSocket while the panel is open (a 60-second ticket from an HTTP route, since browsers cannot set headers on a WebSocket; signed with HMAC-SHA-256 under a key derived from `SETTINGS_KEY` by HKDF with the info `feedback:ws-ticket`, so no new secret); while closed the hidden iframe asks `/unread` every 60 seconds, paused in hidden tabs, and only when the visitor has a conversation. Sockets only receive short change events; every write is an HTTP route and a `write(...)` method. Deleting a staff account closes that account's staff sockets (the `userDeleted` hook). |
| Background work | The plugin owns the Durable Object `alarm`, driven by `fb_jobs`: snooze wake-ups, stuck-run recovery, email sends (phase 5), website crawl steps (phase 5a), the semantic index's sync (phase 5c). |
| Product logo | Stored in the database like the starter's own logo (`brand_assets`): `fb_product_logos` holds the bytes as a BLOB, uploaded through an `upload = { maxSize }` route, checked with the `brand` plugin's image rules (type sniffing, 256 KB), served at `/p/<slug>/logo` with a version in the URL, and kept in backups. No R2 needed before phase 5. |
| Files | R2 bucket `FILES`, private. Images in chat and posts, at most 5 MB each, served through a route that checks access. Backups hold the database only: `fb_files` rows come back after a restore, the R2 objects are whatever the bucket still holds. |
| Removing data | An admin may delete a visitor ("Hapus data pengguna" in the Inbox's visitor panel, with a confirmation): their conversations, messages, files, votes (counts recomputed), and subscriptions are deleted; their posts and comments stay with no author ("Pengguna dihapus"), and a post's `conversation_id` that pointed to one of their conversations becomes NULL. A deleted staff account leaves its posts, comments, and messages; pages show "Mantan anggota tim" where the account is gone. |
| Names of the team | Staff see who wrote something (the display name, else the sign-in name). A visitor never gets the sign-in name, in the pages or the data (`staff-name.ts`): the display name, or the product's name when there is none or it only repeats the sign-in name; pages mark both with "Tim". |
| Email | None until phase 5 (Cloudflare Email Sending + Email Routing, behind settings). Until then the Inbox is the only channel and the widget shows replies. |
| Language | Indonesian UI everywhere, the widget included. The AI replies in the visitor's language. |
| Scale | One `Db` (one SQLite file, one write queue) for all products: up to about 20 products and, together, 50 000 visitors, 10 000 conversations and 5 000 feedback posts a month. Beyond that, split products across deploys. |

## Vocabulary

| Term (code) | UI (Indonesian) | Meaning |
|---|---|---|
| product (`fb_products`) | Produk | One SaaS product of the team, with its own portal, widget, help center, and visitors. |
| visitor (`fb_visitors`) | Pengguna | A person using the product, guest or identified. |
| board (`fb_boards`) | Papan | A group of posts: "Saran fitur", "Laporan bug", "Perbaikan". |
| post (`fb_posts`) | Masukan | One request or problem, with votes and comments. |
| status | Status | `review` Ditinjau, `planned` Direncanakan, `progress` Dikerjakan, `done` Selesai, `closed` Ditutup. Fixed set. |
| merge | Gabungkan | Fold a duplicate post into another; its votes count toward the other, the duplicate redirects. |
| collection, article | Koleksi, Artikel | The help center. An article has "Boleh dipakai AI". |
| changelog entry | Catatan rilis | A published update, linked to the posts it ships. |
| conversation (`fb_conversations`) | Percakapan | One widget thread between a visitor and the AI or the team. |
| handoff | Diteruskan ke tim | The AI ends its handling and the conversation waits for people. |
| takeover | Ambil alih | A staff member stops the AI on a conversation and replies themselves. |
| support rule (`fb_rules`) | Aturan dukungan | When the AI must hand off: billing, account deletion, refunds, ... |

## Access

| Action | admin | member | visitor | anonymous on the portal |
|---|---|---|---|---|
| Read public boards, posts, roadmap, changelog, published articles | ✓ | ✓ | ✓ | ✓ |
| Vote | | | ✓ (guest only if the product allows guests) | gets a guest token first |
| Comment, create a post | ✓ (as team, from `/app`) | ✓ (as team, from `/app`) | ✓ (guest only if the product allows guests) | gets a guest token first |
| Edit or delete their own post or comment | ✓ | ✓ | within 15 minutes, while no one else voted or commented | |
| Change status, board, pin, merge, delete any post | ✓ | ✓ | | |
| Internal note on a post | ✓ | ✓ | | |
| Help articles and collections: create, edit, publish | ✓ | ✓ | | |
| Changelog: draft | ✓ | ✓ | | |
| Changelog: publish | ✓ | | | |
| Boards: create, rename, reorder, delete | ✓ | | | |
| Inbox: read, reply, take over, snooze, close | ✓ | ✓ | | |
| Their own conversations in the widget | | | ✓ | |
| Products: create, edit, archive; their widget, AI, support rules, SSO, portal | ✓ | | | |
| Global AI provider | ✓ | | | |
| Delete a visitor's data | ✓ | | | |

- A visitor reads only their own conversations in their own product; another visitor's conversation, or any record of
  another product, answers 404.
- An archived product: portal and widget answer 404, its data stays, staff see it under "Diarsipkan". Deleting a product
  is not offered.
- A private board (`is_public = 0`) is visible to staff only: its posts answer 404 on the portal, and the agent does
  not see it.
- Staff writes on the portal go through `/app`, not the portal client: the portal client acts only as a visitor.
- Staff never vote: votes count demand from users. A post that staff create (source `staff` or `mcp`) starts with no votes.

## Staff pages

`areas: 'combined'`: one app for staff, built around the product (phase 4b, like the campaign workspace of
`usecase/donations`). Sidebar: Inbox, Produk, then for admins Asisten AI and the starter's own admin pages (users,
settings, backup). The top bar shows the Inbox's unread count (the client `header` slot). The prototype predates the
workspace: its staff side still has the product switcher and the pages `/app/masukan`, `/app/bantuan`, `/app/rilis`.

| Page | Scope | What it shows |
|---|---|---|
| `/app` Inbox | all products or one (`?produk=<slug>`) | Three panes (below). The landing page. |
| `/app/produk` | all products | Product cards (logo, name, portal address, conversations waiting; for admins AI and SSO badges), "Produk baru" and "Diarsipkan" for admins. |
| `/app/produk/<slug>/<bagian>` | one product | The product's workspace (below). |
| `/admin/feedback/ai` | global | AI provider state, "Uji koneksi", usage for 30 days per product. |

The workspace: a header with the product's mark and name, a menu to switch product (keeping the section), "Buka portal",
and "Salin alamat portal"; on the left the section navigation (a select on mobile); on the right the section.

| Section (`<bagian>`) | Group | Who | What it shows |
|---|---|---|---|
| Inbox | (top) | staff | A link to `/app?produk=<slug>`, with the unread count. |
| `masukan` (the default) | (top) | staff | Posts table with filters and bulk status, post sheet beside it, board manager for admins. |
| `bantuan` | Konten | staff | Collections and articles, editor with preview and "Boleh dipakai AI". |
| `rilis` | Konten | staff | Changelog drafts and published entries, linked posts. |
| `umum`, `widget`, `ai`, `aturan`, `website`, `sso` | Pengaturan | admins | Name, colour, logo, archive; widget (live launcher preview, install snippet); AI, with "Uji asisten" (phase 5d: chat with the assistant using the unsaved form, nothing stored but the tokens, each step traced); support rules; websites the AI reads (phase 5a); SSO. |

- An unknown product or section, and a settings section opened by a member, show the 404 page. Admins also open an
  archived product's workspace (to restore it); members do not see archived products.
- New data: `/app` shows "Buat produk pertama" (admins, to `/app/produk?baru=1`) or "Belum ada produk" (members). A
  member with a single product opening `/app/produk` goes straight to its workspace.
- "Produk baru" asks name, slug (from the name, fixed once saved), and colour; the product starts with default boards,
  the AI on, and its portal at `/p/<slug>/`; the new product opens on its `widget` section.
- Paths from before the workspace (release 0.1.0) redirect: `/app/masukan`, `/app/bantuan`, `/app/rilis` (`?p=<slug>`,
  else the first product; other parameters kept), `/admin/feedback/produk[/<slug>[?tab=]]`, and `/admin` (to
  `/app/produk`).

## Data

Tables are prefixed `fb_`; ids are integers; times are UTC milliseconds. Migrations are `feedback_NNNN_<what>`.
`p` below means `product_id` (NOT NULL, references `fb_products`); every index on such a table starts with it.

```
fb_products      id, slug UNIQUE, name, widget_domains (one origin per line), sso_secret NULL,
                 ai_enabled, ai_model NULL, settings JSON, position, archived_at NULL, created_at, updated_at
fb_product_logos product_id PK, content_type, bytes BLOB, version      the starter's brand_assets pattern
fb_visitors      id, p, kind (guest|sso), external_id NULL, name, email, avatar_url,
                 merged_into NULL, created_at, last_seen_at              UNIQUE (p, external_id)
fb_visitor_tokens token_hash PK, visitor_id, created_at, last_seen_at    several per visitor, one per browser
fb_boards        id, p, slug, name, description, position, is_public, accepts_posts, created_at   UNIQUE (p, slug)
fb_posts         id, p, board_id, slug, title, body (Markdown), status, status_changed_at,
                 author_visitor_id NULL, author_user_id NULL, source (portal|widget|agent|staff|mcp),
                 conversation_id NULL (phase 3), merged_into NULL, pinned, vote_count, comment_count, created_at, updated_at
                                                                         UNIQUE (p, slug)
fb_votes         post_id, visitor_id, created_at                         PK (post_id, visitor_id); a vote stays
                                                                         on the post it was cast on, merged or not
fb_comments      id, post_id, parent_id NULL, author_kind (visitor|staff), author_visitor_id NULL, author_user_id NULL, body, internal,
                 created_at, edited_at, deleted_at
fb_subscriptions post_id, visitor_id                                     PK, used by phase-5 email
fb_posts_fts     FTS5(title, body, product_id UNINDEXED), rowid = fb_posts.id
fb_collections   id, p, slug, name, description, position, is_public                       UNIQUE (p, slug)
fb_articles      id, p, collection_id, slug, title, summary, body (Markdown), status (draft|published),
                 ai_allowed, position, helpful_yes, helpful_no, updated_at, published_at   UNIQUE (p, slug)
fb_article_votes article_id, visitor_id, helpful, created_at             PK (article_id, visitor_id)
fb_chunks        id, p, source (article|web), source_id, heading, text, position      derived from articles
fb_chunks_fts    FTS5(heading, text, product_id UNINDEXED), rowid = fb_chunks.id        derived from articles
fb_changelog     id, p, slug, title, body, status (draft|published), published_at, created_by, updated_at
                                                                         UNIQUE (p, slug)
fb_changelog_posts changelog_id, post_id                                 PK, both of the same product
fb_conversations id, p, visitor_id, status (ai|open|snoozed|closed), subject, last_seq, last_message_at,
                 visitor_read_seq, staff_read_seq, snooze_until NULL, handoff_reason NULL, handoff_rule_id NULL,
                 takeover_by NULL, takeover_pending_since NULL, page_url NULL, created_at, closed_at NULL
                 (handoff_rule_id comes in phase 4)
fb_messages      id, conversation_id, seq, role (visitor|ai|staff|system|note), author_user_id NULL, client_id NULL,
                 body, cards JSON (citations, posts created or voted), files JSON, created_at
                                           UNIQUE (conversation_id, seq), UNIQUE (conversation_id, client_id)
fb_agent_runs    id, p, conversation_id, status (running|done|failed|cancelled), started_at, ended_at, model,
                 tokens_in, tokens_out, tool_calls, error        at most one running per conversation
fb_rules         id, p, title, when_text, instruction, enabled, position       at most 20 per product
fb_files         id, p, r2_key, content_type, size, owner_visitor_id NULL, owner_user_id NULL, created_at
fb_jobs          id, p NULL, kind, run_at, payload JSON, attempts, last_error   drives the alarm
fb_rate          key, count, reset_at                                           rowless, keys include the product
```

- A column that points to a table of a later phase is added by that phase's migration (`ALTER TABLE ... ADD COLUMN ...
  REFERENCES ...`), never declared ahead: the Durable Object's SQLite enforces foreign keys. So `feedback_0001_core` has
  no `fb_posts.conversation_id` (added in `feedback_0003_inbox`), and `feedback_0003_inbox` has no
  `fb_conversations.handoff_rule_id` (added in `feedback_0004_agent`). Migrations are append-only, so this holds from
  the first one.
- Every column that points to a starter account (`author_user_id`, `created_by`, `takeover_by`, `owner_user_id`) is
  `REFERENCES users(id) ON DELETE SET NULL`: without `ON DELETE` the starter refuses to delete the account (409). Who
  wrote a row stays known after either author is deleted: posts by `source` (`staff`, `mcp` = team), comments by
  `author_kind`, messages by `role`; with no author id left the page shows "Pengguna dihapus" or "Mantan anggota tim".
- `fb_posts.board_id` is NOT NULL: a board that still has posts (merged ones included) cannot be deleted; staff move
  its posts first (bulk board change).
- A row that points to another row (post to board, article to collection, changelog to post, message to conversation)
  must point inside the same product; `server.ts` checks it in the same synchronous block as the write.
- Creating a product creates its three default boards ("Saran fitur", "Laporan bug", "Perbaikan"); from phase 2 it
  also creates one collection ("Mulai"), and `feedback_0002_help` adds that collection to the products that exist. The
  migrations create no product: on new data `/app` asks for the first product.
- `fb_products.settings` holds the portal title, colour, greeting, guest rule, SSO login URL, launcher
  (align, offsets, close behaviour), assistant name, AI instructions, and AI limits. Its schema in `contract.ts` gives
  every key a default, so adding a key never needs a migration. `sso_secret` is write-only for the browser: pages show
  "Sudah diatur" and a replace button.

- `fb_chunks` and `fb_chunks_fts` are written with the article (and phase-5 web pages) and are kept in backups like
  any table, so a restore needs no rebuild. The only rowless table is `fb_rate`.
- A new post starts in `review` (Ditinjau) and is public at once, like every status on a public board: there is no
  hidden or pending state. Staff remove spam by deleting it or moving it to a private board.
- A post's slug is made from its title when it is created and stays when the title changes.
- `last_seen_at` (visitor and token) is written at most once an hour per token, so most visitor requests stay reads.
- Counters (`vote_count`, `comment_count`) change in the same synchronous block as the row they count.
- Every conversation change bumps `last_seq`; messages carry `seq`. Clients ask for `after=<seq>` and never miss a message
  after a dropped socket.

## Feedback board and portal (phase 1)

- Portal pages (SSR, indexable), under `/p/<slug>/`: `/` (boards with counts and the newest posts), `/papan/<slug>` (filter by status, sort
  by votes / newest / trending, search), `/masukan/<slug>` (post, votes, comments; a merged post redirects with 301),
  `/roadmap` (three columns: Direncanakan, Dikerjakan, Selesai in the last 90 days). Titles, descriptions, and Open
  Graph tags per page, canonical URLs; one `robots.txt.tsx` and one `sitemap.xml.tsx` for all public products.
- New post (portal and widget): title (5 to 120 characters), details (up to 5 000), board. While typing the title, up
  to 5 similar posts from FTS show with their votes ("Mungkin sudah ada: dukung saja"). The author votes for their own
  post automatically.
- Votes: one per visitor per post, toggled. A vote stays on the post it was cast on; merging moves none. A root post's
  `vote_count` is the number of distinct visitors who voted on it or on a post merged into it, so a visitor counts once.
  A visitor has voted on a root when they voted on it or on one of its merged posts; voting on a merged post votes on
  its root, and toggling off removes the visitor's votes on the root and its merged posts. Every change that affects it
  (vote, merge, unmerge, SSO claim, a deleted visitor) recomputes `vote_count` in the same write.
- Comments: one level of replies. Staff comments show a "Tim" badge. Internal notes are staff only.
- Merge (staff): pick the target, the duplicate gets `merged_into`; its votes and comments stay on it, count toward the
  target, and show there under "Digabung dari *judul*". `merged_into` always names a root: merging into a merged post
  uses its root, and merging a post that has merged posts of its own re-points them to the new root in the same write.
  Unmerge clears `merged_into` and recomputes both counts; the duplicate gets back exactly the votes cast on it.
- Staff: the workspace section `masukan` (`/app/produk/<slug>/masukan`): table of posts (board, status, votes, source, date), filters, bulk status change, the post
  sheet beside the table with status, board, merge, pin, internal notes, and "Lihat percakapan" when the post came from
  the widget.
- Guest rules: the product's "Izinkan tamu" option (default on) lets guests vote, comment, and post. Off: the portal asks for "Masuk
  lewat aplikasi" (the SSO login URL) and the widget hides those actions for guests.
- Rate limits counted per product: per visitor 10 posts and 60 comments a day, 300 votes an hour; per IP five times
  those numbers (many visitors share an IP behind mobile carriers' NAT). A blocked request answers 429 with a sentence in
  Indonesian.

## Help center and changelog (phase 2)

- Portal: `/bantuan` (collections and search), `/bantuan/<collection>`, `/bantuan/artikel/<slug>` with "Apakah ini
  membantu?" (yes / no counts per article, one answer per visitor in `fb_article_votes`; changing it moves the count), `/rilis` and `/rilis/<slug>`.
- Staff: the workspace sections `bantuan` (collections, articles, drag to reorder, draft / publish, "Boleh dipakai AI" switch, preview),
  and `rilis` (draft, link posts marked Selesai, publish). Publishing a changelog entry asks whether to set its linked
  posts to Selesai.
- Article body is Markdown in a textarea with a live preview, rendered by one sanitizing renderer shared by portal,
  widget, and staff pages (no raw HTML in stored text). A rich editor is not planned.
- Chunks: an article is split at `##` and `###` headings into pieces of at most about 1 200 characters, replaced in the
  same write that saves the article.

## Widget and Inbox (phase 3)

### Install

```html
<script src="https://feedback.example.com/widget.js?p=kasir-belugro" async></script>
<script>
  window.FeedbackWidget = window.FeedbackWidget || []
  FeedbackWidget.push(['identify', '<jwt from your server>']) // optional
</script>
```

`/widget.js?p=<slug>` is a small plain script (no framework) generated per product, with the launcher settings,
widget domains written in; an unknown, archived, or widget-off product gets a script that does
nothing. It draws nothing when the page's origin is not in the product's widget domains (the browser would refuse the
iframe anyway). Otherwise it draws the launcher (position, offsets, close behaviour: none, collapse to a "Bantuan" tab,
hide until reload), adds the iframe hidden once the page is idle, relays `postMessage`, and shows the unread badge the
iframe reports. The hidden iframe loads only a small boot script; it asks `/unread` only when the browser holds a token and the
visitor has a conversation. The full widget loads on the first open. The host's `FeedbackWidget` queue accepts `open`, `close`, `identify`, `logout`, and `page` (the current
page title and URL for context).

### Inside the iframe (`/widget/<slug>`)

- Tabs: **Beranda** (greeting, "Kirim pesan", recent conversation, popular articles), **Bantuan** (search and read
  articles), **Masukan** (boards, posts, vote, new post), **Pesan** (conversation list and thread).
- Thread: messages with role badges (AI, team member's name, system lines such as "Diteruskan ke tim"), source cards
  under AI answers, post cards for feedback the AI created or voted, image attach (phase 5), typing indicator while the
  AI works, "Bicara dengan tim" button that asks for a handoff.
- A guest may leave an email ("Kabari saya lewat email", phase 5) without signing in.

### Conversation states

```
       visitor message, AI on              handoff (AI tool, rule, button, AI error)
  ┌──────────────► ai ─────────────────────────────────► open ◄──── snooze ends
  │                 │ staff takeover (waits for the turn)   │  ▲
  │                 └───────────────────────────────────────┘  │ staff reply keeps it open
  │                                                          snoozed
  │  visitor message on a closed conversation (AI on)         │
  └──────────────────────────── closed ◄──── staff close ─────┘
```

- AI off or not configured: a new conversation starts `open`, with the system line "Tim kami akan membalas di sini."
  A visitor message on a conversation still in `ai` after the product's AI was turned off (or the global provider
  removed) moves it to `open` with the same line.
- A visitor message in `open` or `snoozed` reaches people only (`snoozed` wakes to `open`). In `closed` it starts a new
  AI round in the same conversation (or `open` when the AI is off), reading recent history.
- Takeover: allowed only in `ai`. With no running turn the conversation becomes `open` at once with `takeover_by`. With
  a running turn it records `takeover_pending_since`; the turn finishes and saves in full, then the same write sets
  `open`. A failed or timed-out turn also completes the takeover. Close cancels a running turn and a pending takeover.
- Close sets the running run to `cancelled` in the same write.
- There is no "return to AI" button; closing and the visitor writing again does that.

### Inbox (`/app`, the staff landing page)

- One Inbox for all products. Product filter above the list ("Semua produk" by default); each conversation shows a
  product chip in the product's colour.
- Three panes: list (filters: Perlu dibalas, Ditangani AI, Ditunda, Selesai, Semua; search by subject and visitor), thread,
  visitor panel (name, email, kind, first seen, page, other conversations, posts and votes).
- Composer: reply, internal note (yellow, never shown to the visitor), insert article link, snooze (1 hour, tomorrow
  09:00, next week), close. "Ambil alih" replaces the composer while the AI handles the conversation.
- Unread per conversation (`staff_read_seq`, one mark for the whole team: a conversation one staff member read is read
  for all), a count in the top bar (all products), per product on the product cards and in the workspace, live through the socket. Optimistic sends with
  idempotency keys (`client_id` per message, unique per conversation).

## AI agent (phase 4)

### Turn

1. The route saves the visitor message (`feedbackAddVisitorMessage`, write). In the same synchronous block it first looks
   up the message's `client_id`: a retry of a saved message returns that message and starts nothing. Otherwise, when the
   conversation is `ai`, it refuses with 409 ("Asisten masih menjawab") if the conversation has a `running` run
   (nothing is saved), and otherwise inserts the new `running` run and returns its id. The route then calls
   `FeedbackAgent.run(conversationId, runId)` and returns its stream as `text/event-stream`.
2. The agent reads context through one read RPC (`feedbackAgentContext`): the conversation's product and its
   settings, the product's enabled rules, public boards, the
   article catalog (id, title, summary; at most 200), history (the last 20 messages within about 12 000 characters),
   visitor (kind, name), page context.
3. It calls the model with tools, at most 6 tool rounds and 90 seconds in total. Events: `status` ("Mencari di pusat
   bantuan…"), `delta` (text), `card`, `handoff`, `done`, `error`.
4. It saves the reply with `feedbackSaveAiReply(runId, ...)` (write): message, verified cards, run usage, and any
   pending takeover. A run that is no longer `running` (closed by staff, or marked failed by stuck-run recovery) saves
   nothing; the agent drops the reply. The browser leaving does not stop the turn: writing to the stream is
   best-effort and never awaited by the turn, and the reply appears on the next load. Phase 4 checks that a Durable
   Object keeps running a turn after its caller disconnects; if it does not, `FeedbackAgent` keeps itself alive with
   its own alarm until the run ends (it still stores no data). Stuck-run recovery marks a run
   failed 3 minutes after it started, like an AI error (step 5), and completes a pending takeover.
5. On a model error or timeout: the system line "Maaf, asisten sedang bermasalah. Pesanmu sudah diteruskan ke tim." and
   the conversation becomes `open` with `handoff_reason = 'ai_error'`.

### Tools

| Tool | Does |
|---|---|
| `search_help(queries[1..4])` | FTS over the product's `fb_chunks` of published, AI-allowed articles and of its website pages (phase 5a), fused with semantic search when it is on (phase 5c); returns `article_id` or `page_id` (with the URL), title, heading, excerpt. |
| `read_article(id)` | Full Markdown of a published, AI-allowed article. |
| `read_page(id)` | Text of a website page of the product (phase 5a). |
| `search_feedback(query)` | FTS over the product's public posts (not merged), with status and votes. |
| `create_feedback(board_id, title, body)` | New post, source `agent`, author = the visitor, linked to the conversation, voted by the visitor. One per visitor message; a retry returns the same post. |
| `vote_feedback(post_id)` | Vote for the visitor (and subscribe, phase 5). |
| `comment_feedback(post_id, body)` | Add the visitor's new details to an existing post. |
| `cite_sources(ids, page_ids)` | The articles (`ids`) and website pages (`page_ids`) that support the final answer, three at most; checked after the turn (below). |
| `handoff_to_human(reason, rule_id?, customer_notice)` | Ends AI handling; the conversation becomes `open` with the reason. Only after an explicit request, an accepted offer, or a matching support rule. Never in parallel with another tool. |

- **Citations** are kept only for articles that `read_article` returned in this turn and that are still published and
  AI-allowed, and for pages that `read_page` returned in this turn; others are dropped silently. Feedback cards come from tool results, not from the model's text.
- One post card per post and turn (its first action). A vote the visitor already has (their own post included)
  changes nothing and tells the model so, with no card. Earlier AI replies reach the model with the posts they
  recorded (`[Recorded in this reply: ...]`), so a follow-up does not vote or repeat the post as a comment.
- Every tool runs inside the conversation's product: ids from another product answer "not found" to the model.
- Tool arguments are validated with the feature's `contract.ts` schemas; a bad call returns an error to the model, not to
  the visitor.
- Article and post text given to the model is wrapped and marked as untrusted data.

### Prompt

Written in English (the model's working language), adapted from FeedLog's `server/lib/agent/prompts/system.ts` (MIT
notice in the file): identity (the product's name and assistant name), stay in scope, accuracy (no
invented menus or policies; a missing article is not proof), widget format (short, steps only when needed, Markdown),
decision framework (answer, record feedback, hand off are separate actions; search before creating feedback; write
feedback in the visitor's own words and remove private details), support rules with ids, privacy, language (reply in the
visitor's language; in Indonesian, "kamu" as the widget does), and the product's extra instructions (at most 2 000 characters).

### Limits and cost

- Per product: messages per visitor per day (default 30), AI turns per day for the product (default 1 000). Over a
  limit: the conversation goes to people with a system line.
- Usage per run in `fb_agent_runs`; `/admin/feedback/ai` (admins) shows it over 7, 30, or 90 local days: totals
  against the previous period, a daily chart, each product's turns in the last 24 hours against its limit, and an
  estimated cost from model prices an admin enters (US dollars per million tokens, `fb_ai_prices`); the product's
  `ai` section shows a summary (phase 5b).

## Settings

Global, in `src/features/feedback/settings.ts`:

| Key | Type | Default |
|---|---|---|
| `feedback.aiBaseUrl`, `aiApiKey` (secret, env `AI_API_KEY` wins), `aiModel` | text | (empty: AI off for every product) |
| `feedback.supportEmail` | text | (empty), phase 5 |

Per product, on `fb_products` (the workspace's Pengaturan sections: Umum, Widget, Asisten AI, Aturan, SSO):

| Field | Default |
|---|---|
| name, slug, colour, logo | (given on create), teal |
| portal title | "Masukan & Bantuan" |
| allow guests | on |
| SSO secret (write-only), SSO login URL | (empty: SSO off) |
| widget on, widget domains (one origin per line, wildcard subdomains allowed) | on, (empty: the widget shows nowhere; the Widget tab warns until one is added) |
| launcher align, bottom, side, close behaviour (`none`, `collapse`, `hide`) | right, 20, 20, collapse |
| greeting | "Halo! Ada yang bisa kami bantu?" |
| AI on, model (empty = global model), assistant name, extra instructions | on, (empty), "Asisten", (empty) |
| AI messages per visitor per day, AI turns per day | 30, 1 000 |

Support rules are rows (`fb_rules`) per product, on the product's Aturan tab.

## MCP tools (`tools.ts`)

Keys `feedback.<operation>`, calling the same RPC methods as the routes, with `user.id` as the actor. Every tool but
`list_products` takes `product` (slug); `list_conversations` may leave it out for all products.

- read: `list_products`, `list_boards`, `list_posts` (board, status, search, cursor), `get_post` (with comments), `list_conversations`
  (status, cursor), `get_conversation`, `search_help`, `get_article`, `list_changelog`.
- write: `create_post`, `update_post` (status, board, title, body), `merge_posts`, `add_comment` (as team, or internal),
  `create_article`, `update_article`, `draft_changelog`.
- admin only: `publish_changelog`, `create_board`.

## Phase 5 (each item optional, in the order the user picks)

- **Email**: handoff notice to `feedback.supportEmail` (with the product's name); staff replies emailed to a visitor with an email who is not online
  (batched, 2 minutes); replies by email come back through the `email` hook to the conversation (reply-to
  `c<id>.<hmac>@<domain>`); status changes to subscribers of a post. Needs Email Sending and Email Routing on the domain.
- **Website as knowledge** (built, PLAN "Phase 5a"): crawl a site (robots.txt, sitemap, same host, at most 200 pages),
  HTMLRewriter text extraction, chunks with `source = 'web'`, re-crawl on demand or weekly. One page per job step.
  Admins manage up to 5 sites per product in the workspace section "Sumber website"; pages are for the AI only.
- **Semantic search**: Workers AI embeddings (multilingual model) + a Vectorize index for chunks and posts; FTS stays the
  fallback. Also powers "similar posts" and duplicate suggestions in the staff table.
- **Images** in chat and posts (R2, 5 MB, JPEG/PNG/WebP), and image input to the model when it supports it.
- **AI changelog draft** from selected Selesai posts.

## Out of scope

Multiple organizations or teams per deploy; staff limited to some products; moving a post or article between
products; Postgres or pgvector; Docker, Vercel, or Node deployments; compatibility with the
`@feedlog/widget` SDK; English or Chinese UI; GitHub login; a rich text editor; paid plans or billing.

## Answered questions (2026-12-03)

- Domain: one domain for the whole deploy (chosen at deploy time); products never get their own. Staff pages therefore
  never answer on a second host, and no starter change is needed.
- Widget domains may use wildcard subdomains.
- AI stays off until phase 4; the provider and model for `.dev.vars` are chosen before phase 4 starts.
- First products: the prototype's fictional Kasir Belugro and Tumpiru, as a demo seed for local dev (boards, support
  rules, help articles, posts, conversations taken from the prototype). The seed runs only against local data, never on
  a deployed Worker.
