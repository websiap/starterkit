# Feedback: plan

Build log and checklist for [SPEC.md](SPEC.md). Tick a box only when the item works in `bun run dev` and its tests pass
(`bun run check`, `bun run test`). Each phase ends with a manual pass in the browser and a rewrite of `HANDOFF.md`.

Status: spec, plan, and prototype written 2026-12-02; spec reviewed by 2026-12-03 (log below). Phases 0 to 4b done
2026-12-03 (phase 4 waits for a pass with a real model). Before each item, check SPEC's "Reuse" table and the other branches.

## Phase 0: project

- [x] `bun run init-project feedback --app-name "Feedback"`; `bun run init-project --check` passes
- [x] `src/project/config.ts`: `disabled: ['home', 'notes']`, `areas: 'combined'`, role labels Pengelola and Tim support,
      `nav` order (Inbox, Masukan, Bantuan, Rilis, then Produk and Asisten AI)
- [x] `src/project/settings.overrides.ts`: public signup hidden
- [x] Plugin skeleton `src/features/feedback/`: `plugin.ts`, `schema.ts`, `contract.ts`, `http.ts`, `client.ts`, and
      `server.ts` split by module as they come (`products.ts`, `visitors.ts`, `rate.ts` so far; `posts.ts`, `help.ts`,
      `inbox.ts`, `agent-store.ts`, `jobs.ts` with their phases). `settings.ts` comes with the AI provider (phase 4).
- [x] Migration `feedback_0001_core`: products, product logos, visitors, visitor tokens, boards, posts (no
      `conversation_id`), votes, comments (`author_kind`), posts FTS (`trigram` works in the Durable Object; kept in
      step by triggers), rate, jobs; `fb_posts.board_id` NOT NULL; `author_user_id` columns `ON DELETE SET NULL`
      (tested: deleting a staff account that wrote a post and a comment succeeds, both rows stay with a NULL author)
- [x] Products: create (default boards), edit (slug fixed), logo upload (the `brand` plugin's checks), archive and
      restore; `settings JSON` with defaults (`readSettings`, `parseSettingsPatch`); SSO secret write-only and stored
      encrypted with `SETTINGS_KEY` (bound to the product id); widget domains checked (wildcard subdomains)
- [x] Admin-only API routes `/api/admin/feedback/products/...` and `/api/admin/feedback/boards` (create, rename,
      reorder, delete only when empty); cross-product 404 tests. Changelog publish and visitor deletion come with
      their tables (phases 2 and 3). Staff read routes: `/api/feedback/products`, `/api/feedback/boards?productId=`
- [x] Staff shell: product switcher (`?p=`, remembered in `localStorage`) in the top bar, through the client
      `header` slot, since the starter has no sidebar slot; "Buat produk pertama" / "Belum ada produk" on `/app`;
      `/admin/feedback/produk` (cards, "Produk baru" dialog, archived list) and the product page (Umum: name, colour,
      logo, archive). Other tabs come with their phases.
- [x] Visitor tokens: 43 base64url characters (others refused), hashed `SHA-256(product_id:token)` in the Worker
      (`visitorTokenHash`, `requestVisitor`), `ensureVisitor` registers a guest inside the first write (a retry finds
      it), `findVisitor` for reads; `last_seen_at` at most hourly; rate limiter `rateAllowed` keyed by product. Tests.
      Used by the first visitor write in phase 1.
- [x] `src/project/testing.ts`: not needed (staff are starter accounts; the shared tests pass without it)
- [x] Temporary `/` page (product names) until the portal; `/admin` redirects to `/admin/feedback/produk`
- [x] Manual pass: create two products, rename one, upload a logo, switch products, archive and restore one; the
      archived one is gone from `/` and the switcher (the switcher falls back when the remembered product is archived;
      the product page of an archived product got "Pulihkan")

## Phase 1: feedback board and portal

- [x] RPC + routes (boards were built in phase 0): posts (create, edit own within 15 minutes, staff update, delete),
      votes (toggle; visitors only, staff never vote), comments (replies, internal notes), similar posts (FTS) while typing.
      `posts.ts`; visitor routes `/api/feedback/v/<slug>/...`, staff routes `/api/feedback/posts...` and
      `/api/feedback/comments/<id>`; bulk status or board; deleting a root brings its merged posts back as roots
- [x] Merge and unmerge: votes stay where cast, `vote_count` counts distinct visitors over the root and its merged
      posts, `merged_into` always a root (re-point on merge); tests: a visitor who voted on both counts once, unmerge
      gives back exactly the duplicate's votes, voting on a merged post votes on the root
- [x] Portal SSR per product under `/p/<slug>/`: `/`, `/papan/<slug>`, `/masukan/<slug>` (301 for merged),
      `/roadmap`; one `robots.txt.tsx` and `sitemap.xml.tsx`; meta, Open Graph, canonical, product colour and logo.
      `portal/Document.tsx` (the `usecase/lms` pattern), `portal/portal.css`; the canonical home is `/p/<slug>` (the
      router has no trailing-slash route; the plugin fallback 301s a path with a trailing slash to the path without it); post
      bodies are Markdown (`markdown.ts` from `usecase/lms`, `markdown-it` added); `/` lists portals, or redirects
      to the only one
- [x] Portal client entry: guest token, vote, comment, new post dialog with similar posts, guests-off state.
      Pages are the same for everyone; the entry asks `/votes?ids=` and re-reads a post with the token for the
      visitor's own marks; guests off shows "Masuk lewat aplikasi" (with the SSO login URL) on a refused write
- [x] Staff `/app/masukan`: table, filters, bulk status, post sheet (status, board, pin, merge, notes). Its own
      table (the starter's `DataTable` has no row selection), filters in the URL, the starter's `DetailDrawer` as the
      sheet (`?view=`), "Masukan baru" as the team, and "Kelola papan" for admins
- [x] Rate limits (per visitor, and per IP at five times those; 429 sentences; also the public similar-post search) and access tests: staff, other visitor (404), guest with guests off, a token or post id of another product
- [x] MCP tools: `list_products`, `list_boards`, `list_posts`, `get_post`, `create_post`, `update_post`, `merge_posts`, `add_comment`,
      `create_board` (`tools.ts`, keys `feedback.<tool>`, `create_board` admin only; boards by id in `list_posts`)
- [x] Demo seed for local dev (Kasir Belugro and Tumpiru from the prototype: boards, posts, votes; later phases add
      articles, changelog, rules, conversations); local data only. `SEED_USER=admin SEED_PASSWORD=... bun run seed:demo
      [url]` (`scripts/seed-feedback-demo.ts`, the `usecase/event` approach: through the API, guests on fake IPs; a
      product that already has posts is skipped)
- [x] Manual pass: a guest posts on a phone, a second guest finds it through similar posts and votes, staff merges a
      duplicate and moves the post to Dikerjakan, the roadmap shows it; the second product's portal shows none of it.
      Done in Playwright, no console errors; found and fixed: a comment typed while the previous one was sending was
      cleared (boxes now lock while sending)

## Phase 2: help center and changelog

- [x] Migration `feedback_0002_help`: collections (with a "Mulai" collection for every existing product), articles,
      article votes, chunks (+ FTS, kept in backups), changelog, changelog posts; product creation now also makes "Mulai"
- [x] Markdown renderer with sanitizing allowlist, shared by portal, widget, and staff (`markdown.ts`; the staff
      preview loads it on demand, `app/MarkdownPreview.tsx`)
- [x] Staff `/app/bantuan`: collections, articles, reorder, draft / publish, AI switch, preview (`app/Help.tsx`;
      "Kelola koleksi" dialog; reorder with up/down buttons)
- [x] Chunking in the same write as the article save; test that a backup and restore keep chunks searchable
      (`help.ts`, `help.test.ts`)
- [x] Portal `/bantuan`, collection, article, search, "Apakah ini membantu?" (visitor API `/articles`, `/articles/<id>`,
      `/articles/<id>/helpful`)
- [x] Staff `/app/rilis` and portal `/rilis`: draft, link Selesai posts, publish (admin), status prompt
      (`app/Changelog.tsx`, `changelog.ts`, `POST /api/admin/feedback/changelog/<id>/publish`)
- [x] MCP tools: `search_help`, `get_article`, `create_article`, `update_article`, `list_changelog`, `draft_changelog`,
      `publish_changelog`
- [x] Manual pass: write three articles, search them from the portal, publish a changelog entry that closes two posts.
      Done in Playwright (articles on Kasir Belugro Pro, the release on Tumpiru, whose posts the seed made), no console
      errors; the guest's "Ya" stays marked after a reload

## Phase 3: widget and Inbox (people only)

- [x] Migration `feedback_0003_inbox`: conversations (no `handoff_rule_id` yet), messages (with `client_id`), and
      `ALTER TABLE fb_posts ADD COLUMN conversation_id ... REFERENCES fb_conversations`
- [x] `/widget.js?p=<slug>` loader generated per product (settings and widget domains written in;
      no API call; does nothing on an unlisted origin), launcher, close behaviours, hidden iframe after idle,
      `postMessage` with origin checks both ways, unread badge, queue API
- [x] `/widget/<slug>`: its own document (boot script, then the full widget), not `spaPage()`; with `frame-ancestors` from the product's widget domains (wildcard subdomains); small boot script for the hidden state, full widget on first open; tabs Beranda, Bantuan, Masukan, Pesan
- [x] One widget-origin matcher for the loader, the iframe's `postMessage` check, and `frame-ancestors`; tests: the
      wildcard matches `https://a.belugro.example`, not `https://belugro.example`, `https://evilbelugro.example`, or
      `http://a.belugro.example`
- [x] SSO: JWT verify (HS256, `exp`, `aud` = slug), identify, claim guest data (conversations, posts, comments by
      update; votes and article votes insert-or-ignore, recount; test: a guest's post stays editable after identify),
      logout; tests with expired, too-long (`exp` over 10 minutes), forged, non-HS256, and other-product
      tokens; a second browser identifying as the same `sub` keeps the first browser's token
- [x] Conversations: start, visitor message (`client_id` idempotency: a retry returns the saved message), `after=<seq>`
      reads, read marks (team-wide)
- [x] Inbox `/app`: all products or one, product chips, list with filters and search, thread, visitor panel, reply, internal note, snooze, close
- [x] WebSockets: staff socket (session), widget socket (HMAC ticket, key from `SETTINGS_KEY` by HKDF), `afterWrite` events, reconnect with backoff;
      widget `/unread` polling while closed (only with a token and a conversation); deleting a staff account closes
      its sockets
- [x] Alarm: snooze wake-ups through `fb_jobs`
- [x] "Hapus data pengguna" (admin) in the visitor panel, also deleting the visitor's tokens, article votes (recount),
      and guest rows merged into them; "Pengguna dihapus" and "Mantan anggota tim" labels; the visitor's posts lose
      `conversation_id`; tests
- [x] Product page tabs Widget (live launcher preview, install snippet with copy, warning while no widget domain is
      set) and SSO
- [x] Manual pass: a test host page on another port embeds the widget; a guest writes, staff replies from the Inbox,
      the reply appears live; identify with a JWT moves the guest's thread to the identified visitor; a second host page
      with the other product lands in the same Inbox with its own chip

## Phase 4: AI agent

- [x] Choose the AI provider and model with the user: none yet; build and test against a fake provider
- [x] Migration `feedback_0004_agent`: agent runs, rules, `ALTER TABLE fb_conversations ADD COLUMN handoff_rule_id ...
      REFERENCES fb_rules`; `src/project/env.d.ts` (`AGENT`), `wrangler.jsonc`: Durable
      Object `FeedbackAgent` (binding `AGENT`, migration `v2`), export from `src/durable-objects.ts`
- [x] Global AI provider and test button ("Uji koneksi") on `/admin/feedback/ai`; product tabs AI (on/off, model,
      assistant name, instructions, limits) and Aturan (at most 20 per product)
- [x] Run start in `feedbackAddVisitorMessage` (409 while a run is `running`, in the same block); `FeedbackAgent`
      runs the given run id: SSE events (best-effort writes), 6 tool rounds, 90-second limit; `feedbackSaveAiReply`
      saves nothing for a run that is no longer `running`; a `client_id` retry returns the saved message, not 409; a
      message on an `ai` conversation whose AI is now off moves it to `open`; tests for each
- [x] Check that a turn keeps running after its caller disconnects (test and `bun run dev`); if not, a keep-alive
      alarm in `FeedbackAgent`
- [x] OpenAI-compatible client over `fetch` (streaming, tool calls), tested against a fake server in tests
- [x] Tools with contract validation; citation check; feedback cards from tool results
- [x] System prompt (MIT notice), untrusted-data wrapping, history window, page context
- [x] Handoff (tool, button, rule, AI error), takeover with a running turn, close cancels a turn; decide what
      "Bicara dengan tim" does while a turn runs (409 or a pending handoff)
- [x] Limits per visitor and per product (from the product row); usage in `fb_agent_runs`; stuck-run recovery job
- [x] `/admin/feedback/ai`: usage for 30 days, per product and in total
- [x] MCP tools: `list_conversations`, `get_conversation` (and `list_products` from phase 1)
- [ ] Manual pass with a real model (waits for a provider and key; the same pass with `scripts/fake-ai.ts` is done): a question answered from an article with a source card, a bug report recorded as
      a post, a refund request handed off by a rule, a staff takeover while the AI is typing, the browser closed
      mid-turn (the reply is there on reload)

## Phase 4b: product workspace

Staff navigation built around the product, like the campaign workspace of `usecase/donations`
(`admin/CampaignSettings.tsx` there: grouped section navigation on the left, a select on mobile, the section on the
right). Client only: no migration, no API or `Db` change. The top-bar product switcher goes; the Inbox stays at the top.

```
Sidebar: Inbox (/app) · Produk (/app/produk) · for admins: Asisten AI, Pengguna, Pengaturan, Backup
/app/produk/:slug/:bagian
  header: mark + name (a menu to switch product, keeping the section) · Buka portal ↗ · copy portal address
  Percakapan: Inbox ↗ (/app?produk=<slug>)
  Masukan:    masukan (posts, board manager for admins)
  Konten:     bantuan (articles) · rilis (changelog)
  Pengaturan (admins only): umum · widget · ai · aturan · sso
```

- [x] SPEC "Staff pages" rewritten for the workspace (pages table, sidebar, URLs, single product, members); the
      prototype keeps the old staff navigation (a note in SPEC says so)
- [x] `/app/produk`: the product cards from `/admin/feedback/produk` for all staff (admins: "Produk baru" and
      "Diarsipkan"; members: cards only); one product and not an admin → straight to its workspace; none → "Buat
      produk pertama" (admins) or "Belum ada produk"
- [x] `/app/produk/:slug/:bagian` (routes `routes/app/produk/[slug]/[bagian].tsx` and `[slug].tsx`, which opens `masukan`): the
      section navigation and header; an unknown slug or section, or a settings section for a member → 404 page
- [x] The current product comes from the route: `useCurrentProduct` reads `:slug` (no `?p=`, no `localStorage`);
      Posts, Help, and Changelog become sections unchanged inside; ProductPage's tabs become the Pengaturan sections
      (no `?tab=`)
- [x] Remove `ProductSwitcher` (and the commit's portal and "Produk baru" items); `StaffHeader` keeps the Inbox count
- [x] Old paths redirect: `/app/masukan`, `/app/bantuan`, `/app/rilis` (with `?p=`, else the first product, keeping
      `view`, `artikel`, `catatan`) and `/admin/feedback/produk[/<slug>[?tab=]]` to the workspace; `/admin` to
      `/app/produk`
- [x] Links updated: Inbox cards and post links, `Products.tsx` after create, `AiPage.tsx` usage rows (to the
      product's `ai` section), nav order in `src/project/config.ts`; links between `/app` and `/admin` stay plain `<a>`
- [x] `/admin/feedback/ai` stays global (provider state, "Uji koneksi", 30-day usage of all products)
- [x] Tests: none of the server changes; `bun run check`, `bun run test`
- [x] Manual pass: admin and member, desktop and mobile (section select), single product, old links, switching
      product keeps the section, deep links (`?view=`, `?artikel=`) inside the workspace; no console errors

## Phase 5: options (the user picks the order)

- [ ] Email: handoff notice, offline replies, replies by email, subscriber notices (migration: subscriptions)
- [x] Website as knowledge (crawl, chunks, re-crawl): phase 5a below
- [x] Semantic search (Workers AI embeddings + Vectorize): phase 5c below
- [ ] Images in chat and posts (migration: files; R2 `FILES` in `wrangler.jsonc` and `src/project/env.d.ts`)
- [ ] AI changelog draft
- [x] AI usage page: phase 5b below (agreed 2026-12-04, before semantic search)
- [x] AI test room ("Uji asisten"): phase 5d below (agreed 2026-12-04, after the production pass)

### Phase 5d: AI test room ("Uji asisten")

Admins try the agent in the product's `ai` section before visitors meet it: the same prompt, tools, articles, website
pages, rules, boards, and semantic search, with the settings form as it stands (saved or not). Nothing a test does is
stored as data: no conversation, no post, vote, comment, or hand-off. Its tokens are recorded apart, so the usage page
can show what tests cost without mixing them into visitors' answers or the product's daily limit.

```
/app/produk/<slug>/ai   (admins; under the settings form)
  Uji asisten   "Memakai pengaturan di atas, termasuk yang belum disimpan. Tidak ada yang tersimpan."
    chat (left): visitor bubbles, AI answers with source cards; post cards and hand-offs marked "Simulasi"
      composer · "Mulai ulang"
    trace (right; under the chat on mobile), per answer: each tool call in order
      search_help: the queries, each result (article or page) and where it came from (kata kunci, semantik, or both),
        or "Pencarian semantik mati" / "tidak tersedia"
      read_article / read_page: title · search_feedback: the posts found
      create/vote/comment: what would be written · handoff: reason and rule
      model · rounds · tokens in/out · seconds
/admin/feedback/ai  Pemakaian: one line "Uji asisten: N jawaban, X token, ~$Y" for the period and product filter
```

- `POST /api/admin/feedback/products/:id/ai-test` (admins, as `/api/admin`): `{ messages: [{ role: 'visitor'|'ai',
  body, posts? }], draft: { assistantName, model, instructions } }`, the last message the visitor's; at most 20
  messages and the history limits of a turn; the draft checked like the product settings. The browser keeps the
  history. The answer is the turn's event stream plus `trace` and `usage` events (`TestEvent` in `contract.ts`).
- The turn runs in the route's request (no `FeedbackAgent`, no run row), with the turn's limits (6 tool rounds, 90 s).
  The model loop is shared with `runTurn`; the tools take their writes as a parameter: the real ones go through the
  run's RPC methods, the test ones only check (the board exists and takes posts, the post is public) and answer as if
  done (a created post has id 0).
- Migration `feedback_0008_ai_tests`: `fb_ai_tests(id, product_id, model, tokens_in, tokens_out, created_at)`, one row
  per test answer (write RPC). The usage report adds `tests` (per product and model in the period).
- Works with the product's AI off (to try it first); refuses with the provider not configured.

- [x] Shared model loop; tool writes as a parameter (real, test); `trace` from `search_help` (keyword or semantic)
- [x] Route, context without a conversation, `fb_ai_tests`, the report's `tests`
- [x] "Uji asisten" in the `ai` section; the usage line on `/admin/feedback/ai`
- [x] Tests: nothing written by a test (posts, votes, comments, conversations, runs), the draft used, trace and usage
      events, the test row and report, admins only, refusals
- [x] Manual pass in local dev with the real model: desktop and mobile, an unsaved instruction used, a simulated
      post, the usage line; no console errors
- [x] Manual pass in production after a release (semantic results marked in the trace)

### Phase 5c: semantic search (optional)

Agreed 2026-12-04: Workers AI makes the vectors and Vectorize stores and searches them, through bindings (no API key).
The search for the agent's `search_help` gains meaning ("cara bayar" finds "metode pembayaran"); the FTS search stays
and both are fused. Off until an admin turns it on; without the bindings working (local dev, tests) it stays off and
everything works as now.

Depends on work outside this branch, in this order:

1. `main` (committed locally, not pushed): `scripts/release.ts` copies `vectorize` from `src/project/installer.json`
   into `release.json` (dimensions, metric, metadata indexes, which `wrangler.json` cannot hold); `vite.config.ts` and
   `vitest.config.ts` turn remote bindings off (else `preview`, the release smoke test, and the tests need a Cloudflare
   login: checked, they fail without one), `CLOUDFLARE_REMOTE_BINDINGS=1 bun run dev` turns them on.
2. `usecase/installer`: the `ai` and `vectorize` bindings, one index per installation (`<worker>-<binding>`) created
   with its metadata indexes, relay rules, the token's Vectorize permission. Released and deployed before a feedback
   release with these bindings, which older installers refuse.

```
wrangler.jsonc       "ai": { "binding": "AI" }, "vectorize": [{ "binding": "VECTORS", "index_name": "feedback-chunks" }]
installer.json       "vectorize": [{ "binding": "VECTORS", "dimensions": 256, "metric": "cosine",
                                     "metadataIndexes": [{ "propertyName": "product_id", "indexType": "number" }] }]
model                @cf/google/embeddinggemma-2, dimensions 256 (Matryoshka; 768 native), multilingual, $0.0017 per
                     1M tokens. 256 rather than bge-m3's 1024: Vectorize Free stores 5M dimensions (~19 500 chunks
                     at 256, ~4 900 at 1024). Prefixes: "title: <heading> | text: <text>", "task: search result | query: <q>"
vector               id = fb_chunks.id, metadata { product_id }; queries filter on product_id

fb_chunk_vectors     chunk_id PK, product_id          rowless: chunks that are in the index
fb_vector_deletes    chunk_id PK                      rowless: vectors to delete from the index
  trigger: a deleted chunk that is in fb_chunk_vectors moves to fb_vector_deletes
  rowless (left out of backups, as the index is): a restored database starts with both empty, so every chunk is
  embedded again (upsert overwrites by id); vectors of chunks gone since stay as orphans, which searches skip
setting            feedback.semanticSearch (off): /admin/feedback/ai, "Pencarian semantik", with "N dari M potongan
                   terindeks", the last error, and "Bangun ulang indeks"
```

- [x] `main` and installer done first (above); this branch merges `main` (`sync-main`)
- [x] Bindings in `wrangler.jsonc` and `src/project/env.d.ts`; `src/project/installer.json` gains `vectorize`
- [x] Migration `feedback_0007_semantic` (`fb_semantic`, both tables, the triggers); `rowlessTables` gains them
- [x] `vectors.ts`: the only code that touches `env.AI` and `env.VECTORS` (embed a batch, upsert, delete by ids,
      query with the product filter), and a test double set by tests (workerd cannot reach the real ones)
- [x] Job `vector_sync` in the alarm (`{ steps }`): read up to 20 chunks not in the index and up to 500 pending
      deletes; embed and upsert, delete; write: record the upserted chunks still present (one deleted meanwhile goes
      to `fb_vector_deletes`), clear the deleted. Scheduled after an article save, a crawl, a product delete, and
      when the setting turns on; turning it off queues every vector for deletion. A failure keeps the work and
      retries with the job's backoff; the error shows on the page
- [x] Search: `search_help` embeds its queries in one call, queries Vectorize (topK 20, per query), resolves the ids
      through a new RPC that applies the same visibility as the FTS search (`feedbackChunkHits(productId, ids,
      scope)`: articles the AI may see, pages that were read), and fuses both lists by reciprocal rank (k = 60).
      Any failure falls back to FTS alone
- [x] Usage page: the semantic card (setting, indexed count, last error, rebuild) and an estimate against the free
      allowance: stored dimensions (indexed chunks × 256 / 5M) and queried dimensions this month
- [x] Tests (with the double): sync embeds new chunks, deletes vectors of removed and re-chunked articles (products are archived,
      never deleted), the setting off; a failure kept and caught up; a rebuild embeds again; search fuses and respects visibility and product;
      failure falls back to FTS; `bun run check`, `bun run test`
- [x] Manual pass against a real index, then a release once the installer supports the bindings (done in production
      on v0.5.0 instead of with `CLOUDFLARE_REMOTE_BINDINGS=1`; see the log)

### Phase 5b: AI usage page

`/admin/feedback/ai` (admins only, as now) becomes the place to see how much the AI is used and what it costs; the
product's `ai` section shows a summary. Data from `fb_agent_runs`, which records each turn's model, tokens, hand-off,
and status. The estimated cost uses prices per model in US dollars per million tokens, entered by an admin on this
page (a product may use its own model).

```
/admin/feedback/ai
  Penyedia (as now: base URL, key set, default model, "Uji koneksi", link to Pengaturan)
  Pemakaian   [7 / 30 / 90 hari]  [Semua produk | <product>]
    tiles: Jawaban AI · Tidak diteruskan ke tim (%) · Gagal (%) · Token (input, output) · Perkiraan biaya (USD)
           each with its change against the previous period
    chart: per day (the browser's local day), metric select: jawaban, token, biaya
    table per product: AI on/off and model · jawaban · diteruskan · gagal · token · biaya · 24 jam terakhir vs batas
  Harga model: one row per model used in the last 90 days (and each model priced before): input and output USD per
    1M tokens; a model without a price shows "Belum ada harga" and counts no cost
/app/produk/<slug>/ai  (top of the section): 24 jam terakhir vs batas · 30 hari: jawaban, token, perkiraan biaya ·
    link "Lihat pemakaian" (plain <a>, /admin is another SPA)

fb_ai_prices  model PK, input_per_m REAL, output_per_m REAL, updated_at          (global, not per product)
```

- [x] Migration `feedback_0006_ai_prices`; `contract.ts`: `AI_USAGE_PERIODS` (7, 30, 90), `parseAiPrice` (model up to
      200 characters, prices 0 to 1 000), the report types, and a pure `usageCost(rows, prices)`
- [x] `turns.ts`: `aiUsageReport(days, offsetMinutes, now)` replaces `aiUsage`: rows per local day, product, and
      model over twice the period (the previous period for the tiles' change), each product's turns in the last 24
      hours (how the limit counts) with its `aiTurnsPerDay`, the models used in 90 days, and the prices;
      `setAiPrice`, `deleteAiPrice`
- [x] Routes: `GET /api/admin/feedback/ai?days=&offset=` (the browser's `getTimezoneOffset()`, bounded to ±14 h);
      `PUT` and `DELETE /api/admin/feedback/ai/prices`; a product's summary for its `ai` section from the same report,
      filtered on the client
- [x] `AiPage.tsx`: period and product selects, `StatCard` tiles with change (`src/ui/StatCard.tsx`), `BarChart`
      (`src/ui/BarChart.tsx`), the product table, the prices editor; empty states ("Belum ada jawaban AI di periode
      ini")
- [x] `AiSettings.tsx`: the summary at the top of the product's `ai` section
- [x] Tests: report grouping by local day (an offset moves a turn to the next day), previous period, last 24 hours
      per product, products kept apart, prices (validation, update, delete, admins only), `usageCost` with a model
      without a price; `bun run check`, `bun run test`
- [x] Manual pass: desktop and mobile, a period with no turns, a product with its own model, prices entered and
      removed, the workspace summary

### Phase 5a: website as knowledge

An admin adds a product's websites; the Durable Object reads them in the background and the AI agent searches and cites
their pages beside the help articles. Pages are for the AI only: the portal and widget help search stay articles.

```
fb_web_sites  id, p, url (start URL), host, status (idle|crawling), crawl (number of the current crawl), robots JSON,
              page_count, error NULL, crawled_at NULL, next_crawl_at NULL, created_at          UNIQUE (p, url)
fb_web_pages  id, site_id (CASCADE), p, url, title, hash, status (queued|done|skipped|failed), seen_crawl, error NULL,
              fetched_at NULL                                                                UNIQUE (site_id, url)
fb_chunks     source = 'web', source_id = fb_web_pages.id (written in the same write as the page)
```

- [x] Migration `feedback_0005_web`; limits in `contract.ts`: 5 sites per product, 200 pages per site, 2 MB and 10 s
      per fetch, 50 000 characters of text per page
- [x] Jobs: `runAlarm` takes handlers with a network stage (read under the lock, fetch outside it, write under the
      lock), the only kind being `web_crawl` (payload `{ site }`); job payloads name a conversation or a site
- [x] `web.ts` (runs in `Db`): one page per job step, then the next step 1 s later (or the site's Crawl-delay, at most
      10 s). The first step of a crawl reads `robots.txt` (the `*` group, Allow/Disallow longest match with `*` and
      `$`) and the sitemaps it names or `/sitemap.xml` (one level of sitemap index). Each step fetches one queued
      page, `redirect: 'manual'` followed at most 3 times on the same host, http/https only, `text/html` only;
      HTMLRewriter takes the title and the text of `<main>`/`<article>` (else `<body>`) without script, style, nav,
      header, footer, aside, form, and svg, h1 to h3 as `##` headings; `noindex` pages are skipped; same-host links
      (no fragment, no file extensions such as images or PDF) are queued up to the cap. Text is chunked with
      `chunkArticle`; an unchanged page (same hash) keeps its chunks. When nothing is queued the crawl ends: pages not
      seen in it are deleted with their chunks, `crawled_at` set, the next crawl scheduled 7 days later. A step of an
      old crawl (deleted site, newer crawl) writes nothing
- [x] RPC (admin): `feedbackWebSites`, `feedbackAddWebSite` (starts the first crawl), `feedbackCrawlWebSite` ("Baca
      ulang"; a running crawl restarts), `feedbackDeleteWebSite` (pages, chunks, and job in one write),
      `feedbackWebPages`; a site of another product answers 404
- [x] Search: `searchHelp` in the `ai` scope also returns web chunks (`source: 'web'`, page id, URL, title);
      `feedbackWebPage(productId, id)` gives a page's text to the agent
- [x] Agent: `search_help` results say `article_id` or `page_id`; new tool `read_page(id)`; `cite_sources` takes
      `ids` (articles) and `page_ids`; source cards for pages (`{ type: 'source', page_id, url, title }`) only for pages
      read in the turn; the widget and Inbox open them as external links; the prompt names websites as a source;
      `scripts/fake-ai.ts` reads and cites a page
- [x] Workspace section `website` "Sumber website" under Pengaturan (admins): sites with status ("Membaca 34 dari
      200 halaman", "142 halaman, dibaca 3 Des 10.20", the error), "Baca ulang", "Hapus", "Tambah situs"; a site's
      pages (URL, title, status, reason); refreshes every 3 s while a crawl runs
- [x] Tests: HTML extraction (main text, skipped parts, headings, noindex, links), robots rules, a crawl over a
      stubbed `fetch` (sitemap, same host only, cap, redirect to another host refused, non-HTML skipped), re-crawl
      (unchanged page keeps its chunks, a vanished page is removed), delete, product isolation, the agent finding,
      reading, and citing a page; `bun run check`, `bun run test`
- [x] Manual pass: a small site served by the widget's test host, add it, watch the crawl, ask the fake AI, see the
      page card in the widget and the Inbox, re-crawl after a change, delete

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
  domains, AI off until phase 4, demo seed from the prototype's Kasir Belugro and Tumpiru.
- 2026-12-03: second review: tokens per browser (`fb_visitor_tokens`, created on the first write), staff never vote,
  article votes table, message `client_id`, agent runs and rules in `feedback_0004_agent`, R2 and `FeedbackAgent` moved
  to the phases that use them, one wildcard origin matcher, JWT `alg` and `exp` checks, `review` posts public, AI
  turned off mid-conversation, a turn after the caller disconnects checked in phase 4.
- 2026-12-03: third review: votes stay on the post they were cast on (distinct count over merged posts, so unmerge is
  exact); the default collection waits for phase 2; columns pointing to later tables are added by later migrations;
  product logo as a BLOB like the `brand` plugin, not R2; SSO claim moves posts, comments, and article votes too.
  Dropped the FTS check from phase 0 (backup of FTS is tested on `main`; the first migration shows whether `trigram`
  exists). Added SPEC's "Reuse" table and the rule to check other branches first.
- 2026-12-03: fourth check (Phase 0–1 blockers only): `author_user_id` references `users` with `ON DELETE SET NULL` (the
  starter refuses to delete a referenced account); `fb_comments.author_kind`; the browser makes the visitor token and its
  hash includes the product id; `fb_posts.board_id` NOT NULL.
- 2026-12-03: phase 0 built. Deviations from the spec: the product switcher sits in the top bar (client `header`
  slot), not the sidebar, to avoid a change on `main`; `fb_rate` uses `usecase/event`'s columns (`key, count,
  reset_at`); the SSO secret is stored encrypted with `SETTINGS_KEY`; the launcher close options gained `none` from
  the prototype; colours are the prototype's six, teal `#0d7680` first.
- 2026-12-03: phase 1 built. Deviations from the spec: the portal's home is `/p/<slug>` (no trailing slash; the
  plugin's fallback 301s one away, since the file router has no trailing-slash route); post bodies render as Markdown
  with `markdown-it` (copied from `usecase/lms`); `fb_rate` keys are per visitor and per IP, counted together in one
  write (`visitorAllowed`); the public similar-post search is limited to 120 a minute per IP; deleting a root post
  brings its merged posts back as roots; `/app/masukan` has its own table (the starter's `DataTable` has no row
  selection); MCP `list_posts` filters by `board_id`. Not built yet: SSO sign-in on the portal (phase 3, with
  `identify`), so with guests off the portal only explains "Masuk lewat aplikasi".
- 2026-12-03: phase 2 built. Deviations from the spec: `fb_changelog` has `version` (the prototype's "Versi 2.14") and
  `created_at`; a chunk's heading is "Article › Section" so the article's title matches every piece; help search asks
  for every word first, then any word; a private collection hides its articles from the portal but the AI may still use
  them; the collection slug `artikel` is reserved (the portal's `/bantuan/artikel/<slug>`); "Apakah ini membantu?"
  works for guests even with guests off (it is not a post, vote, or comment); members delete drafts, only admins
  change or delete a published entry; articles reorder with up/down buttons instead of drag; the demo seed adds the
  prototype's articles and changelog, each part skipped for a product that already has some.
- 2026-12-03: phase 3 built. Deviations from the spec: the Inbox's unread count sits in the top bar (the starter's
  sidebar has no badge slot), next to the product switcher, which shows per-product counts; the count is conversations
  in Perlu dibalas a visitor wrote in after the team last read them; `fb_conversations` gained `last_visitor_seq` (the
  unread mark) and `page_title`; until phase 4 every conversation starts `open` with "Tim kami akan membalas di sini.",
  and a visitor writing on a closed one reopens it with the same line; a guest may not start a conversation when the
  product takes no guests; the staff thread refetches whole (the widget asks `after=<seq>`); the loader's launcher
  lives in an open shadow root, and its close behaviours are a small dismiss button (`collapse` leaves a "Bantuan"
  side tab, `hide` hides it until reload); the widget's Masukan tab lists and votes on posts and sends new ones, and
  opens a post on the portal; deleting a staff account closes its sockets through `afterWrite` re-checking sessions
  (no `userDeleted` hook needed); the alarm reads due jobs under the lock (the lock test requires it); the staff help
  endpoint takes `?q=` for "Sisipkan artikel"; product page tabs are Umum, Widget, and SSO (AI and Aturan in phase 4);
  the demo seed adds the prototype's conversations (without AI turns) and widget domains `http://localhost:5300` and
  `:5301` for the test host pages.
- 2026-12-03: phase 4 built against a fake provider (the user has no model yet). Deviations from the spec: the shared
  provider (base URL, API key as an encrypted secret setting, default model) is edited on the starter's settings page,
  section "Asisten AI" (`settings.ts`); `/admin/feedback/ai` shows its state, "Uji koneksi", and 30-day usage, and links
  there; no `AI_API_KEY` environment variable; limits are rolling 24 hours (turns per visitor, turns per product); the
  system prompt is written for this project; "Bicara dengan tim" while a turn runs answers 409 `busy` (the button is
  hidden while the AI types); a visitor writing on a closed conversation goes back to the AI when it is available; the
  answer to a visitor write that starts a turn is an event stream (`thread` or `message`, then `status`, `delta`,
  `card`, `handoff`, `error`, `done`), JSON otherwise; the turn keeps running after the reader leaves (test), with a
  keep-alive alarm in `FeedbackAgent` while it runs; staff take over with a note ("… mengambil alih dari asisten"),
  pending until a running turn saves; `handoff_reason` holds `takeover`, `visitor`, `ai_error`, or the AI's own reason,
  and the Inbox shows it with the rule's title; AI answers render as Markdown in the widget; MCP
  `list_conversations` filters like the Inbox. `scripts/fake-ai.ts` is an OpenAI-compatible fake for local runs.
- 2026-12-03: released `feedback/v0.1.0` for install testing. Added a portal link and "Produk baru" to the product
  switcher (522790eb), then decided with the user to replace the switcher with a product workspace like the campaign
  workspace of `usecase/donations`: phase 4b, planned before phase 5.
- 2026-12-03: phase 4b built. Deviations: the Inbox link sits at the top of the section navigation with `masukan` in an
  unlabelled group; the settings sections keep their cards' own titles (no section heading above them); the sections'
  page headers became `SectionHeader` (h2: the workspace header holds the h1); the widget settings grid gained
  `grid-cols-1` (its install snippet overflowed narrow screens). `useCurrentProduct` and the remembered product are
  gone. Old paths redirect (`app/LegacyRedirect.tsx`); `/admin/...` pages leave with a full load (another SPA).
- 2026-12-04: phase 5a built (website as knowledge). Deviations from the plan: `fb_web_sites.delay_ms` keeps the
  site's step delay (robots.txt Crawl-delay, 1 to 10 s); the agent searches pages through their own RPC
  (`feedbackSearchWeb`, at most 3 hits per query after the article hits) instead of a wider `searchHelp`; a page card
  is its own card type (`page`, opened as an external link); the alarm runner takes handlers with a network stage
  (`{ steps }`, which keep their own job); links in nav, header, and footer are followed though their text is left
  out; a page whose text equals another page of the same crawl is skipped ("Isinya sama dengan ..."); a skipped or
  failed page loses its chunks until a later crawl reads it; the site's error is the first page's error when no page
  could be read. The manual pass ran with the provider the user has set (`cx/gpt-6.2-sol`), not the fake AI: it
  searched, read, and cited a website page.
- 2026-12-04: phase 5b built (AI usage page). Deviations from the plan: "Selesai oleh AI" counts turns that ended
  with an answer and no hand-off (`answered` in the report rows); only "Jawaban AI" shows a change against the
  previous period (the shared `StatCard` colours a rise green, which would be wrong for cost or failures), the cost
  tile names the previous period's cost instead; the product filter changes the tiles and chart, the product table
  always lists every product; turns without a model (a failure before the model answered) count in totals but have no
  price row; `useAiState` and the workspace summary share the page's 30-day query; prices accept a comma as the
  decimal mark.
- 2026-12-04: phase 5c built (semantic search). `main` gained the Vectorize shapes in `release.json` and remote
  bindings off by default (pushed, bae5bbfa); the installer supports `ai` and `vectorize` (pushed on
  `usecase/installer`, not released). Deviations from the plan: the switch lives in its own `fb_semantic` row (not a
  setting), so turning it on queues the job in the same write; a new chunk or a vector to delete queues the job through
  triggers on `fb_chunks` and `fb_vector_deletes`, so every write path (articles, crawls) is covered without code in
  each; the usage estimate shows stored dimensions only (queried dimensions depend on how many searches run, which the
  app does not count); a binding's failure is named on the page ("Workers AI gagal: ..."); an admin's switch or
  rebuild runs the job at once with fresh retries. Local dev and tests cannot reach the bindings: the page shows the
  binding's error and the agent keeps to keywords. The pass against a real index is still open.
- 2026-12-04: production pass of v0.5.0 (`feedback.websiap-dev.workers.dev`): real Workers AI and Vectorize indexed
  every chunk; the real model found articles from paraphrases sharing no keyword, kept an `aiAllowed: false` article
  and a draft out, voted, commented, and created posts, handed off on request, and answered in English. Two UI fixes
  followed (the full "Terindeks" bar was red; a time ahead of the device's clock read "dalam 2 detik").
- 2026-12-04: phase 5d built, "Uji asisten". As planned, plus: the panel sits under the AI settings card, so saving the
  form starts the test chat over (the section remounts on save); `productContext` is shared by a turn and a test (a
  turn still reads an archived product's context); the tools take their writes as `FeedbackWrites` (`runWrites` for a
  visitor's turn, `testWrites` in `agent/trial.ts`); `modelLoop` is the loop both share; the widget's event reader is
  `readEventStream` in `portal/visitor-api.ts`, used by both.
- 2026-12-04: production pass of v0.6.0: "Uji asisten" traced semantic results (a domain question whose keyword search
  found one chunk; the rest came from semantic search), used an unsaved assistant name and instruction, simulated a
  post, kept a follow-up from recording it again, and recorded its tokens apart (the Inbox and the daily limit
  unchanged). The v0.5.1 agent fixes held in the widget: one card for a vote and a comment, no second vote or
  repeated comment after "iya tolong dicatat", "kamu" throughout.
- 2026-12-27: 0.6.3 prepared (small fixes, no new migration of this plugin): visitors no longer get the team's sign-in
  names (`staff-name.ts`; the public changelog read has no author at all); the product list says "AI belum diatur"
  until a provider, its key, and a model are set (`ai_ready`, `aiState`); the Inbox, the AI page, the post drawer, the
  portal, and the widget no longer widen or clip with long names and unbroken text; the demo products are Kasir Belugro
  and Tumpiru (invented; web search and DNS found no product of that name), and the seed keeps the AI off while it
  plays conversations. Tried on 0.6.2 data upgraded to this version.
