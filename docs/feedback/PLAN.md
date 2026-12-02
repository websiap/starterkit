# Feedback: plan

Build log and checklist for [SPEC.md](SPEC.md). Tick a box only when the item works in `bun run dev` and its tests pass
(`bun run check`, `bun run test`). Each phase ends with a manual pass in the browser and a rewrite of `HANDOFF.md`.

Status: spec, plan, and prototype written 2026-12-02, changed the same day to several products per deploy.
`init-project feedback` done. Nothing built yet.

## Phase 0: project

- [x] `bun run init-project feedback --app-name "Feedback"`; `bun run init-project --check` passes
- [ ] `src/project/config.ts`: `disabled: ['home', 'notes']`, `areas: 'combined'`, `nav` order (Inbox, Masukan,
      Bantuan, Rilis)
- [ ] `src/project/settings.overrides.ts`: public signup hidden
- [ ] `src/project/env.d.ts` (`FILES`, `AGENT`), `wrangler.jsonc`: R2 `FILES`, Durable Object `FeedbackAgent`
      (binding `AGENT`, migration `v2`), export from `src/durable-objects.ts`
- [ ] Plugin skeleton `src/features/feedback/` (`plugin.ts`, `contract.ts`, `server.ts` split by module: `visitors.ts`,
      `posts.ts`, `help.ts`, `inbox.ts`, `agent-store.ts`, `jobs.ts`), `settings.ts`, `client.ts`
- [ ] Migration `feedback_0001_core`: products, visitors, boards, posts, votes, comments, subscriptions, posts FTS
      (with `product_id UNINDEXED`), rate, jobs; every content table with `product_id` and indexes led by it
- [ ] Products: create (default boards and collection), edit (slug fixed), archive; `settings JSON` schema with
      defaults; write-only SSO secret; product resolution from `/p/<slug>/` and `/api/feedback/v/<slug>/`; tests for cross-product 404s
- [ ] Staff shell: product switcher in the sidebar (`?p=`, remembered), "Buat produk pertama" empty state,
      `/admin/feedback/produk` list and the product page's Umum tab
- [ ] Visitor tokens: issue per product, hash, read from `X-Feedback-Visitor`, reject another product's token; rate
      limiter helper keyed by product, with tests
- [ ] Check that the Durable Object's SQLite has FTS5 with the `trigram` tokenizer, and that a backup and restore keep
      an FTS table's rows (a throwaway test table)
- [ ] `src/project/testing.ts` so the shared starter tests pass
- [ ] Temporary `/` page (product list) so the site does not 404 before phase 1; `/admin` redirects to
      `/admin/feedback/produk`

## Phase 1: feedback board and portal

- [ ] RPC + routes: boards (admin CRUD, reorder), posts (create, edit own within 15 minutes, staff update, delete),
      votes (toggle), comments (replies, internal notes), similar posts (FTS) while typing
- [ ] Merge and unmerge with vote moves, chain to root, recount; tests for double votes and chains
- [ ] Portal SSR per product under `/p/<slug>/`: `/`, `/papan/<slug>`, `/masukan/<slug>` (301 for merged),
      `/roadmap`; one `robots.txt.tsx` and `sitemap.xml.tsx`; meta, Open Graph, canonical, product colour and logo
- [ ] Portal client entry: guest token, vote, comment, new post dialog with similar posts, guests-off state
- [ ] Staff `/app/masukan`: table, filters, bulk status, post sheet (status, board, pin, merge, notes)
- [ ] Rate limits (per visitor, and per IP at five times those; 429 sentences) and access tests: staff, other visitor (404), guest with guests off, a token or post id of another product
- [ ] MCP tools: `list_products`, `list_boards`, `list_posts`, `get_post`, `create_post`, `update_post`, `merge_posts`, `add_comment`,
      `create_board`
- [ ] Demo seed for local dev (Kasir Pintar and RestoKu from the prototype: boards, posts, votes; later phases add
      articles, changelog, rules, conversations); local data only
- [ ] Manual pass: a guest posts on a phone, a second guest finds it through similar posts and votes, staff merges a
      duplicate and moves the post to Dikerjakan, the roadmap shows it; the second product's portal shows none of it

## Phase 2: help center and changelog

- [ ] Migration `feedback_0002_help`: collections, articles, chunks (+ FTS, kept in backups), changelog, changelog posts
- [ ] Markdown renderer with sanitizing allowlist, shared by portal, widget, and staff
- [ ] Staff `/app/bantuan`: collections, articles, reorder, draft / publish, AI switch, preview
- [ ] Chunking in the same write as the article save; test that a backup and restore keep chunks searchable
- [ ] Portal `/bantuan`, collection, article, search, "Apakah ini membantu?"
- [ ] Staff `/app/rilis` and portal `/rilis`: draft, link Selesai posts, publish (admin), status prompt
- [ ] MCP tools: `search_help`, `get_article`, `create_article`, `update_article`, `list_changelog`, `draft_changelog`,
      `publish_changelog`
- [ ] Manual pass: write three articles, search them from the portal, publish a changelog entry that closes two posts

## Phase 3: widget and Inbox (people only)

- [ ] Migration `feedback_0003_inbox`: conversations, messages, rules, files
- [ ] `/widget.js?p=<slug>` loader generated per product (settings and widget domains written in;
      no API call; does nothing on an unlisted origin), launcher, close behaviours, hidden iframe after idle,
      `postMessage` with origin checks both ways, unread badge, queue API
- [ ] `/widget/<slug>` client page with `frame-ancestors` from the product's widget domains (wildcard subdomains); small boot script for the hidden state, full widget on first open; tabs Beranda, Bantuan, Masukan, Pesan
- [ ] SSO: JWT verify (HS256, `exp`, `aud` = slug), identify, claim guest data (votes insert-or-ignore, recount),
      logout; tests with expired, forged, and other-product tokens
- [ ] Conversations: start, visitor message (`client_id` idempotency), `after=<seq>` reads, read marks
- [ ] Inbox `/app`: all products or one, product chips, list with filters and search, thread, visitor panel, reply, internal note, snooze, close
- [ ] WebSockets: staff socket (session), widget socket (HMAC ticket, key from `SETTINGS_KEY` by HKDF), `afterWrite` events, reconnect with backoff;
      widget `/unread` polling while closed
- [ ] Alarm: snooze wake-ups through `fb_jobs`
- [ ] "Hapus data pengguna" (admin) in the visitor panel; "Pengguna dihapus" and "Mantan anggota tim" labels; tests
- [ ] Product page tabs Widget (live launcher preview, install snippet with copy, warning while no widget domain is
      set) and SSO
- [ ] Manual pass: a test host page on another port embeds the widget; a guest writes, staff replies from the Inbox,
      the reply appears live; identify with a JWT moves the guest's thread to the identified visitor; a second host page
      with the other product lands in the same Inbox with its own chip

## Phase 4: AI agent

- [ ] Choose the AI provider and model for `.dev.vars` with the user
- [ ] Global AI provider and test button ("Uji koneksi") on `/admin/feedback/ai`; product tabs AI (on/off, model,
      assistant name, instructions, limits) and Aturan (at most 20 per product)
- [ ] Run start in `feedbackAddVisitorMessage` (409 while a run is `running`, in the same block); `FeedbackAgent`
      runs the given run id: SSE events (best-effort writes), 6 tool rounds, 90-second limit; `feedbackSaveAiReply`
      saves nothing for a run that is no longer `running`; tests for both races
- [ ] OpenAI-compatible client over `fetch` (streaming, tool calls), tested against a fake server in tests
- [ ] Tools with contract validation; citation check; feedback cards from tool results
- [ ] System prompt (MIT notice), untrusted-data wrapping, history window, page context
- [ ] Handoff (tool, button, rule, AI error), takeover with a running turn, close cancels a turn
- [ ] Limits per visitor and per product (from the product row); usage in `fb_agent_runs`; stuck-run recovery job
- [ ] `/admin/feedback/ai`: usage for 30 days, per product and in total
- [ ] MCP tools: `list_conversations`, `get_conversation` (and `list_products` from phase 1)
- [ ] Manual pass with a real model: a question answered from an article with a source card, a bug report recorded as
      a post, a refund request handed off by a rule, a staff takeover while the AI is typing, the browser closed
      mid-turn (the reply is there on reload)

## Phase 5: options (the user picks the order)

- [ ] Email: handoff notice, offline replies, replies by email, subscriber notices
- [ ] Website as knowledge (crawl, chunks, re-crawl)
- [ ] Semantic search (Workers AI embeddings + Vectorize)
- [ ] Images in chat and posts
- [ ] AI changelog draft

## Log

- 2026-12-02: studied FeedLog; wrote SPEC, PLAN, HANDOFF, and the interactive prototype
  (`docs/feedback/prototype/index.html`). Branch created in the worktree `.claude/worktrees/feedback`.
- 2026-12-02: changed to several products per deploy (one team; another team deploys its own). Added the staff pages
  to the spec and the staff side (product switcher, Masukan, Bantuan, Rilis, Produk) to the prototype.
- 2026-12-02: moved the worktree to `../websiap-starterkit-feedback`, next to the other project worktrees.
- 2026-12-03: review of the spec. Loader generated per product (`/widget.js?p=<slug>`, no CORS), iframe from the
  portal host, hidden iframe for unread; chunks kept in backups (no rebuild job); AI run start and cancel decided in
  `Db`; `/admin` redirect; slug fixed; `postMessage` origin checks and JWT `aud`; ticket key from `SETTINGS_KEY`;
  deleting a visitor's data; FTS stores its own text; per-IP limits looser; new posts start in `review`.
- 2026-12-03: open questions answered: one domain per deploy (no product domains, no `portal_host`), wildcard widget
  domains, AI off until phase 4, demo seed from the prototype's Kasir Pintar and RestoKu.
