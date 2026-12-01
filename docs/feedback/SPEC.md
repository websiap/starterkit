# Feedback: spec

Branch `usecase/feedback`, Worker `feedback` (class `FeedbackDb`). Customer support and product feedback for one
SaaS product: a widget inside the product (AI answers, help articles, feedback), a shared Inbox where people take over
from the AI, a public portal (feedback boards with votes, roadmap, changelog, help center), and MCP tools for AI apps.
Built on the starter as one plugin, `src/features/feedback/`. Each product runs its own Worker.

**The product idea follows FeedLog** (github.com/linkcraftstudio/feedlog, read on 2 December 2026 at `main`: Nuxt 4,
PostgreSQL with pgvector, Mastra). The source is in `~/.opensrc/repos/github.com/linkcraftstudio/feedlog/main` on the
author's machine. The prototype of our version is `docs/feedback/prototype/index.html`.

## Licence boundary

FeedLog is MIT (© 2026 LinkCraft Studio). We rebuild it for our stack; its code is Vue and Postgres and does not carry
over. Where we adapt text from it (agent prompt rules, tool descriptions), the file says so in a header comment with
the MIT notice. Never use the name, logo, screenshots, or CDN images of FeedLog in the product.

## Decisions

| Topic | Decision |
|---|---|
| Tenancy | **One product per Worker.** No organizations, no workspace switcher. FeedLog's multi-org hosting is out of scope; a second product is a second deploy. |
| Staff | Starter accounts. `admin` = Pengelola (everything), `member` = Tim support (Inbox, feedback moderation, help articles, changelog drafts). Public signup stays hidden; admins create staff on the starter's users page. |
| End users | **Not starter accounts.** A `fb_visitors` row per person: guest (anonymous token), or identified by the product through SSO. Visitors never sign in to `/app`. |
| Visitor identity | A random token kept in the browser's `localStorage` (inside the widget iframe it is partitioned per host site, which is what we want) and sent as the header `X-Feedback-Visitor`. Not a cookie: third-party iframe cookies are blocked by browsers. Stored hashed (SHA-256). |
| SSO | The product's server signs a short JWT (HS256, `exp` ≤ 10 minutes, `sub`, `name`, `email`, optional `avatar`) with the secret setting `feedback.ssoSecret`. The widget passes it to `identify`; the server verifies it with WebCrypto and binds the visitor to `external_id = sub`. A guest's conversations and votes in the same browser move to the identified visitor (claim). |
| Widget | A loader script `/widget.js` adds a launcher button and an **iframe** of `/widget` (a plugin client page). Every call from inside the iframe is same-Origin, so the starter's browser checks stay as they are. The host page talks to the iframe only through `postMessage` (`open`, `close`, `identify`, `unread`). `/widget` answers with `Content-Security-Policy: frame-ancestors` from the setting `feedback.widgetDomains`. No CORS, no `serverApi`. |
| Portal | Public SSR pages under our domain (`home` disabled): boards, post, roadmap, changelog, help center. Interactive parts (vote, comment, new post) are one client entry (`portal/entry.tsx`) that uses the same visitor token. |
| AI provider | Any OpenAI-compatible chat-completions API with tool calling (settings: base URL, API key, model), as in `usecase/ai-agent-meal-helper`. No Mastra, no SDK: a small tool loop over `fetch` with SSE. AI off or unset = every conversation goes to people. |
| Agent runtime | A second Durable Object class, `FeedbackAgent`, one per conversation (`idFromName('c:<id>')`). It runs one turn at a time, streams events to the caller, and saves through `Db` RPC methods (each takes the write lock itself). It keeps no data of its own beyond the running flag. The model call never runs inside `Db` or inside a `write(...)`. |
| Search | SQLite FTS5 in `Db` (trigram tokenizer, which works for Indonesian and English without stemming). Help articles are split into chunks by heading for the agent. Semantic search (Workers AI embeddings + Vectorize) is phase 5 and optional. |
| Realtime | Staff Inbox: one WebSocket per tab to `Db` through the plugin's `fetch` hook (tag `feedback`, plus `staff`). Widget: a WebSocket while the panel is open (a 60-second HMAC ticket from an HTTP route, since browsers cannot set headers on a WebSocket); while closed it asks `/unread` every 60 seconds, paused in hidden tabs. Sockets only receive short change events; every write is an HTTP route and a `write(...)` method. |
| Background work | The plugin owns the Durable Object `alarm`, driven by `fb_jobs`: snooze wake-ups, stuck-run recovery, chunk rebuilds, email sends (phase 5), website crawl steps (phase 5). |
| Files | R2 bucket `FILES`, private. Images in chat and posts, at most 5 MB each, served through a route that checks access. |
| Email | None until phase 5 (Cloudflare Email Sending + Email Routing, behind settings). Until then the Inbox is the only channel and the widget shows replies. |
| Language | Indonesian UI everywhere, the widget included. The AI replies in the visitor's language. |
| Scale | One product: up to about 20 000 visitors, 5 000 conversations and 2 000 feedback posts a month. |

## Vocabulary

| Term (code) | UI (Indonesian) | Meaning |
|---|---|---|
| visitor (`fb_visitors`) | Pengguna | A person using the product, guest or identified. |
| board (`fb_boards`) | Papan | A group of posts: "Saran fitur", "Laporan bug", "Perbaikan". |
| post (`fb_posts`) | Masukan | One request or problem, with votes and comments. |
| status | Status | `review` Ditinjau, `planned` Direncanakan, `progress` Dikerjakan, `done` Selesai, `closed` Ditutup. Fixed set. |
| merge | Gabungkan | Fold a duplicate post into another; votes move, the duplicate redirects. |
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
| Vote, comment, create a post | ✓ (as team) | ✓ (as team) | ✓ (guest only if `feedback.allowGuest`) | gets a guest token first |
| Edit or delete their own post or comment | ✓ | ✓ | within 15 minutes, while no one else voted or commented | |
| Change status, board, pin, merge, delete any post | ✓ | ✓ | | |
| Internal note on a post | ✓ | ✓ | | |
| Help articles and collections: create, edit, publish | ✓ | ✓ | | |
| Changelog: draft | ✓ | ✓ | | |
| Changelog: publish | ✓ | | | |
| Boards: create, rename, reorder, delete | ✓ | | | |
| Inbox: read, reply, take over, snooze, close | ✓ | ✓ | | |
| Their own conversations in the widget | | | ✓ | |
| Settings: widget, AI, support rules, SSO, portal | ✓ | | | |

- A visitor reads only their own conversations; another visitor's conversation answers 404.
- A private board (`is_public = 0`) is visible to staff only: its posts answer 404 on the portal, and the agent does
  not see it.
- Staff writes on the portal go through `/app`, not the portal client: the portal client acts only as a visitor.

## Data

Tables are prefixed `fb_`; ids are integers; times are UTC milliseconds. Migrations are `feedback_NNNN_<what>`.

```
fb_visitors      id, token_hash UNIQUE, kind (guest|sso), external_id UNIQUE NULL, name, email, avatar_url,
                 merged_into NULL, created_at, last_seen_at
fb_boards        id, slug UNIQUE, name, description, position, is_public, accepts_posts, created_at
fb_posts         id, board_id NULL, slug UNIQUE, title, body (Markdown), status, status_changed_at,
                 author_visitor_id NULL, author_user_id NULL, source (portal|widget|agent|staff|mcp),
                 conversation_id NULL, merged_into NULL, pinned, vote_count, comment_count, created_at, updated_at
fb_votes         post_id, visitor_id, created_at                         PK (post_id, visitor_id)
fb_comments      id, post_id, parent_id NULL, author_visitor_id NULL, author_user_id NULL, body, internal,
                 created_at, edited_at, deleted_at
fb_subscriptions post_id, visitor_id                                     PK, used by phase-5 email
fb_posts_fts     FTS5(title, body), rowid = fb_posts.id
fb_collections   id, slug UNIQUE, name, description, position, is_public
fb_articles      id, collection_id, slug UNIQUE, title, summary, body (Markdown), status (draft|published),
                 ai_allowed, position, helpful_yes, helpful_no, updated_at, published_at
fb_chunks        id, source (article|web), source_id, heading, text, position         derived, rowless
fb_chunks_fts    FTS5(heading, text), rowid = fb_chunks.id                              derived, rowless
fb_changelog     id, slug UNIQUE, title, body, status (draft|published), published_at, created_by, updated_at
fb_changelog_posts changelog_id, post_id                                 PK
fb_conversations id, visitor_id, status (ai|open|snoozed|closed), subject, last_seq, last_message_at,
                 visitor_read_seq, staff_read_seq, snooze_until NULL, handoff_reason NULL, handoff_rule_id NULL,
                 takeover_by NULL, takeover_pending_since NULL, page_url NULL, created_at, closed_at NULL
fb_messages      id, conversation_id, seq, role (visitor|ai|staff|system|note), author_user_id NULL, body,
                 cards JSON (citations, posts created or voted), files JSON, created_at   UNIQUE (conversation_id, seq)
fb_agent_runs    id, conversation_id, status (running|done|failed|cancelled), started_at, ended_at, model,
                 tokens_in, tokens_out, tool_calls, error
fb_rules         id, title, when_text, instruction, enabled, position          at most 20
fb_files         id, r2_key, content_type, size, owner_visitor_id NULL, owner_user_id NULL, created_at
fb_jobs          id, kind, run_at, payload JSON, attempts, last_error           drives the alarm
fb_rate          key, window_start, count                                       rowless
```

- `fb_chunks` and `fb_chunks_fts` are rebuilt from articles (and phase-5 web pages), so they stay out of backups. After
  a restore the `init` hook sees articles without chunks and the alarm schedules a rebuild job (init does not write; the
  job does).
- Counters (`vote_count`, `comment_count`) change in the same synchronous block as the row they count.
- Every conversation change bumps `last_seq`; messages carry `seq`. Clients ask for `after=<seq>` and never miss a message
  after a dropped socket.

## Feedback board and portal (phase 1)

- Portal pages (SSR, indexable): `/` (boards with counts and the newest posts), `/papan/<slug>` (filter by status, sort
  by votes / newest / trending, search), `/masukan/<slug>` (post, votes, comments; a merged post redirects with 301),
  `/roadmap` (three columns: Direncanakan, Dikerjakan, Selesai in the last 90 days). Titles, descriptions, and Open
  Graph tags per page; `robots.txt.tsx` and `sitemap.xml.tsx`.
- New post (portal and widget): title (5 to 120 characters), details (up to 5 000), board. While typing the title, up
  to 5 similar posts from FTS show with their votes ("Mungkin sudah ada: dukung saja"). The author votes for their own
  post automatically.
- Votes: one per visitor per post, toggled. Merged posts count each visitor once.
- Comments: one level of replies. Staff comments show a "Tim" badge. Internal notes are staff only.
- Merge (staff): pick the target, the duplicate gets `merged_into`, its votes move (insert or ignore), its comments stay
  and show on the target under "Digabung dari *judul*". A merged post cannot be the target of another merge; merging
  into a post that is itself merged follows the chain to the root. Unmerge restores the duplicate and recomputes counts.
- Staff area `/app/masukan`: table of posts (board, status, votes, source, date), filters, bulk status change, the post
  sheet beside the table with status, board, merge, pin, internal notes, and "Lihat percakapan" when the post came from
  the widget.
- Guest rules: `feedback.allowGuest` (default on) lets guests vote, comment, and post. Off: the portal asks for "Masuk
  lewat aplikasi" (the SSO login URL) and the widget hides those actions for guests.
- Rate limits per visitor and per IP: 10 posts and 60 comments a day, 300 votes an hour. A blocked request answers 429
  with a sentence in Indonesian.

## Help center and changelog (phase 2)

- Portal: `/bantuan` (collections and search), `/bantuan/<collection>`, `/bantuan/artikel/<slug>` with "Apakah ini
  membantu?" (yes / no counts per article, one answer per visitor), `/rilis` and `/rilis/<slug>`.
- Staff: `/app/bantuan` (collections, articles, drag to reorder, draft / publish, "Boleh dipakai AI" switch, preview),
  `/app/rilis` (draft, link posts marked Selesai, publish). Publishing a changelog entry asks whether to set its linked
  posts to Selesai.
- Article body is Markdown in a textarea with a live preview, rendered by one sanitizing renderer shared by portal,
  widget, and staff pages (no raw HTML in stored text). A rich editor is not planned.
- Chunks: an article is split at `##` and `###` headings into pieces of at most about 1 200 characters, rebuilt in the
  same write that saves the article.

## Widget and Inbox (phase 3)

### Install

```html
<script src="https://feedback.example.com/widget.js" async></script>
<script>
  window.FeedbackWidget = window.FeedbackWidget || []
  FeedbackWidget.push(['identify', '<jwt from your server>']) // optional
</script>
```

`/widget.js` is a small plain script (no framework): it reads the launcher settings from `/api/feedback/widget/config`,
draws the launcher (position, offsets, close behaviour: none, collapse to a "Bantuan" tab, hide until reload), loads the
iframe lazily on the first open, relays `postMessage`, and shows the unread badge. The host's `FeedbackWidget` queue
accepts `open`, `close`, `identify`, `logout`, and `page` (the current page title and URL for context).

### Inside the iframe (`/widget`)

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
- A visitor message in `open` or `snoozed` reaches people only (`snoozed` wakes to `open`). In `closed` it starts a new
  AI round in the same conversation (or `open` when the AI is off), reading recent history.
- Takeover: allowed only in `ai`. With no running turn the conversation becomes `open` at once with `takeover_by`. With
  a running turn it records `takeover_pending_since`; the turn finishes and saves in full, then the same write sets
  `open`. A failed or timed-out turn also completes the takeover. Close cancels a running turn and a pending takeover.
- There is no "return to AI" button; closing and the visitor writing again does that.

### Inbox (`/app`, the staff landing page)

- Three panes: list (filters: Perlu dibalas, Ditangani AI, Ditunda, Selesai, Semua; search by subject and visitor), thread,
  visitor panel (name, email, kind, first seen, page, other conversations, posts and votes).
- Composer: reply, internal note (yellow, never shown to the visitor), insert article link, snooze (1 hour, tomorrow
  09:00, next week), close. "Ambil alih" replaces the composer while the AI handles the conversation.
- Unread per conversation (`staff_read_seq`), a count in the sidebar, live through the socket. Optimistic sends with
  idempotency keys (`client_id` per message, unique per conversation).

## AI agent (phase 4)

### Turn

1. The route saves the visitor message (`feedbackAddVisitorMessage`, write). If the conversation is `ai`, it calls
   `FeedbackAgent.run(conversationId)` and returns its stream as `text/event-stream`. A second message while a turn runs
   answers 409 ("Asisten masih menjawab").
2. The agent reads context through one read RPC (`feedbackAgentContext`): settings, enabled rules, public boards, the
   article catalog (id, title, summary; at most 200), history (the last 20 messages within about 12 000 characters),
   visitor (kind, name), page context.
3. It calls the model with tools, at most 6 tool rounds and 90 seconds in total. Events: `status` ("Mencari di pusat
   bantuan…"), `delta` (text), `card`, `handoff`, `done`, `error`.
4. It saves the reply with `feedbackSaveAiReply` (write): message, verified cards, run usage, and any pending takeover.
   The browser leaving does not stop the turn; the reply appears on the next load.
5. On a model error or timeout: the system line "Maaf, asisten sedang bermasalah. Pesanmu sudah diteruskan ke tim." and
   the conversation becomes `open` with `handoff_reason = 'ai_error'`.

### Tools

| Tool | Does |
|---|---|
| `search_help(queries[1..4])` | FTS over `fb_chunks` of published, AI-allowed articles (and phase-5 web pages); returns source id, title, heading, excerpt. |
| `read_article(id)` | Full Markdown of a published, AI-allowed article. |
| `search_feedback(query)` | FTS over public posts (not merged), with status and votes. |
| `create_feedback(board_id, title, body)` | New post, source `agent`, author = the visitor, linked to the conversation, voted by the visitor. One per visitor message; a retry returns the same post. |
| `vote_feedback(post_id)` | Vote for the visitor (and subscribe, phase 5). |
| `comment_feedback(post_id, body)` | Add the visitor's new details to an existing post. |
| `cite_sources(ids[1..3])` | The articles that support the final answer; checked after the turn (below). |
| `handoff_to_human(reason, rule_id?, customer_notice)` | Ends AI handling; the conversation becomes `open` with the reason. Only after an explicit request, an accepted offer, or a matching support rule. Never in parallel with another tool. |

- **Citations** are kept only for articles that `read_article` returned in this turn and that are still published and
  AI-allowed; others are dropped silently. Feedback cards come from tool results, not from the model's text.
- Tool arguments are validated with the feature's `contract.ts` schemas; a bad call returns an error to the model, not to
  the visitor.
- Article and post text given to the model is wrapped and marked as untrusted data.

### Prompt

Written in English (the model's working language), adapted from FeedLog's `server/lib/agent/prompts/system.ts` (MIT
notice in the file): identity (product name from `site.title`, assistant name setting), stay in scope, accuracy (no
invented menus or policies; a missing article is not proof), widget format (short, steps only when needed, Markdown),
decision framework (answer, record feedback, hand off are separate actions; search before creating feedback; write
feedback in the visitor's own words and remove private details), support rules with ids, privacy, language (reply in the
visitor's language), and the admin's extra instructions (setting, at most 2 000 characters).

### Limits and cost

- Settings: messages per visitor per day (default 30), AI turns per day for the whole product (default 1 000). Over a
  limit: the conversation goes to people with a system line.
- Usage per run in `fb_agent_runs`; `/admin/feedback/ai` shows turns, tokens, handoffs, and failures per day for 30 days.

## Settings (`src/features/feedback/settings.ts`)

| Key | Type | Default |
|---|---|---|
| `feedback.portalTitle` | text | "Masukan & Bantuan" |
| `feedback.allowGuest` | boolean | true |
| `feedback.ssoSecret` | secret | (empty: SSO off) |
| `feedback.ssoLoginUrl` | text | (empty) |
| `feedback.widgetEnabled` | boolean | true |
| `feedback.widgetDomains` | text (one origin per line) | (empty: only this site) |
| `feedback.widgetAlign`, `widgetBottom`, `widgetSide`, `widgetClose` | select / number | right, 20, 20, collapse |
| `feedback.greeting` | text | "Halo! Ada yang bisa kami bantu?" |
| `feedback.supportEmail` | text | (empty) |
| `feedback.aiBaseUrl`, `aiApiKey` (secret, env `AI_API_KEY` wins), `aiModel` | text | (empty: AI off) |
| `feedback.assistantName` | text | "Asisten" |
| `feedback.aiInstructions` | long text | (empty) |
| `feedback.aiVisitorDaily`, `aiProductDaily` | number | 30, 1 000 |

Support rules are rows (`fb_rules`), edited on `/admin/feedback/aturan`, not settings.

## MCP tools (`tools.ts`)

Keys `feedback.<operation>`, calling the same RPC methods as the routes, with `user.id` as the actor:

- read: `list_boards`, `list_posts` (board, status, search, cursor), `get_post` (with comments), `list_conversations`
  (status, cursor), `get_conversation`, `search_help`, `get_article`, `list_changelog`.
- write: `create_post`, `update_post` (status, board, title, body), `merge_posts`, `add_comment` (as team, or internal),
  `create_article`, `update_article`, `draft_changelog`.
- admin only: `publish_changelog`, `create_board`.

## Phase 5 (each item optional, in the order the user picks)

- **Email**: handoff notice to `feedback.supportEmail`; staff replies emailed to a visitor with an email who is not online
  (batched, 2 minutes); replies by email come back through the `email` hook to the conversation (reply-to
  `c<id>.<hmac>@<domain>`); status changes to subscribers of a post. Needs Email Sending and Email Routing on the domain.
- **Website as knowledge**: crawl a site (robots.txt, sitemap, same host, at most 200 pages), HTMLRewriter text
  extraction, chunks with `source = 'web'`, re-crawl on demand or weekly. One page per job step.
- **Semantic search**: Workers AI embeddings (multilingual model) + a Vectorize index for chunks and posts; FTS stays the
  fallback. Also powers "similar posts" and duplicate suggestions in the staff table.
- **Images** in chat and posts (R2, 5 MB, JPEG/PNG/WebP), and image input to the model when it supports it.
- **AI changelog draft** from selected Selesai posts.

## Out of scope

Multiple organizations per deploy; Postgres or pgvector; Docker, Vercel, or Node deployments; compatibility with the
`@feedlog/widget` SDK; English or Chinese UI; GitHub login; a rich text editor; paid plans or billing.

## Open questions

- Domain for the portal and widget per deployment, and whether the widget domain list should allow wildcards
  (`*.example.com`).
- The first product to try it on (sets the boards, support rules, and help content of the demo seed).
- AI provider and model for the default `.dev.vars` (the user's choice).
