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
- [ ] Products: create (default boards and collection), edit, archive; `settings JSON` schema with defaults;
      write-only SSO secret; product resolution from `Host` or `/p/<slug>/`; tests for cross-product 404s
- [ ] Staff shell: product switcher in the sidebar (`?p=`, remembered), "Buat produk pertama" empty state,
      `/admin/feedback/produk` list and the product page's Umum tab
- [ ] Visitor tokens: issue per product, hash, read from `X-Feedback-Visitor`, reject another product's token; rate
      limiter helper keyed by product, with tests
- [ ] Check that the starter's same-Origin check and session work on a second host (custom domain) in `bun run dev`
- [ ] `src/project/testing.ts` so the shared starter tests pass
- [ ] Temporary `/` page (product list) so the site does not 404 before phase 1

## Phase 1: feedback board and portal

- [ ] RPC + routes: boards (admin CRUD, reorder), posts (create, edit own within 15 minutes, staff update, delete),
      votes (toggle), comments (replies, internal notes), similar posts (FTS) while typing
- [ ] Merge and unmerge with vote moves, chain to root, recount; tests for double votes and chains
- [ ] Portal SSR per product (own host or `/p/<slug>/`): `/`, `/papan/<slug>`, `/masukan/<slug>` (301 for merged),
      `/roadmap`, `robots.txt.tsx`, `sitemap.xml.tsx` per host, meta, Open Graph, canonical, product colour and logo
- [ ] Portal client entry: guest token, vote, comment, new post dialog with similar posts, guests-off state
- [ ] Staff `/app/masukan`: table, filters, bulk status, post sheet (status, board, pin, merge, notes)
- [ ] Rate limits (429 sentences) and access tests: staff, other visitor (404), guest with guests off, a token or post id of another product
- [ ] MCP tools: `list_boards`, `list_posts`, `get_post`, `create_post`, `update_post`, `merge_posts`, `add_comment`,
      `create_board`
- [ ] Manual pass: a guest posts on a phone, a second guest finds it through similar posts and votes, staff merges a
      duplicate and moves the post to Dikerjakan, the roadmap shows it; the second product's portal shows none of it

## Phase 2: help center and changelog

- [ ] Migration `feedback_0002_help`: collections, articles, chunks (+ FTS, rowless), changelog, changelog posts
- [ ] Markdown renderer with sanitizing allowlist, shared by portal, widget, and staff
- [ ] Staff `/app/bantuan`: collections, articles, reorder, draft / publish, AI switch, preview
- [ ] Chunking on save; rebuild job when chunks are missing (after a restore)
- [ ] Portal `/bantuan`, collection, article, search, "Apakah ini membantu?"
- [ ] Staff `/app/rilis` and portal `/rilis`: draft, link Selesai posts, publish (admin), status prompt
- [ ] MCP tools: `search_help`, `get_article`, `create_article`, `update_article`, `list_changelog`, `draft_changelog`,
      `publish_changelog`
- [ ] Manual pass: write three articles, search them from the portal, publish a changelog entry that closes two posts

## Phase 3: widget and Inbox (people only)

- [ ] Migration `feedback_0003_inbox`: conversations, messages, rules, files
- [ ] `/widget.js` loader (launcher, close behaviours, lazy iframe, `postMessage`, unread badge, queue API)
- [ ] `/widget/<slug>` client page with `frame-ancestors` from the product's widget domains; tabs Beranda, Bantuan,
      Masukan, Pesan
- [ ] SSO: JWT verify (HS256, `exp`), identify, claim guest data, logout; tests with expired and forged tokens
- [ ] Conversations: start, visitor message (`client_id` idempotency), `after=<seq>` reads, read marks
- [ ] Inbox `/app`: all products or one, product chips, list with filters and search, thread, visitor panel, reply, internal note, snooze, close
- [ ] WebSockets: staff socket (session), widget socket (HMAC ticket), `afterWrite` events, reconnect with backoff;
      widget `/unread` polling while closed
- [ ] Alarm: snooze wake-ups through `fb_jobs`
- [ ] Product page tabs Widget (live launcher preview, install snippet with copy) and SSO
- [ ] Manual pass: a test host page on another port embeds the widget; a guest writes, staff replies from the Inbox,
      the reply appears live; identify with a JWT moves the guest's thread to the identified visitor; a second host page
      with the other product lands in the same Inbox with its own chip

## Phase 4: AI agent

- [ ] Global AI provider and test button ("Uji koneksi") on `/admin/feedback/ai`; product tabs AI (on/off, model,
      assistant name, instructions, limits) and Aturan (at most 20 per product)
- [ ] `FeedbackAgent` Durable Object: one turn at a time, SSE events, 6 tool rounds, 90-second limit
- [ ] OpenAI-compatible client over `fetch` (streaming, tool calls), tested against a fake server in tests
- [ ] Tools with contract validation; citation check; feedback cards from tool results
- [ ] System prompt (MIT notice), untrusted-data wrapping, history window, page context
- [ ] Handoff (tool, button, rule, AI error), takeover with a running turn, close cancels a turn
- [ ] Limits per visitor and per product (from the product row); usage in `fb_agent_runs`; stuck-run recovery job
- [ ] `/admin/feedback/ai`: usage for 30 days, per product and in total
- [ ] MCP tools: `list_conversations`, `get_conversation` (and `list_products` from phase 1)
- [ ] Manual pass with a real model: a question answered from an article with a source card, a bug report recorded as
      a post, a refund request handed off by a rule, a staff takeover while the AI is typing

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
