# Feedback: project notes

Rules for this project branch (`usecase/feedback`). `AGENTS.md` (from `main`) still applies.

## Reading order

1. `docs/feedback/HANDOFF.md`: where the work stands and what is next.
2. `docs/feedback/SPEC.md`: what we build and the decisions behind it.
3. `docs/feedback/PLAN.md`: checklist, phase by phase.
4. `docs/feedback/prototype/index.html`: the interactive prototype (screens, copy, flows).

## Rules

- Before designing or building a piece, look for it in `main` and the other `usecase/*` branches
  (`git grep <pattern> origin/usecase/<name>`), and in SPEC's "Reuse" table. Import what `main` has; copy another
  branch's approach and tests (never import across branches). Do not plan a check or test that `main` or another branch
  already proves.

- The idea follows FeedLog (MIT). Text adapted from it (prompt rules, tool descriptions) carries the MIT notice in a
  header comment. Never use the name, logo, or images of FeedLog in the product.
- One plugin, `src/features/feedback/`. RPC methods are prefixed `feedback`; tables `fb_`; migrations
  `feedback_NNNN_<what>`.
- One deploy serves several products of one team (`fb_products`). Every root table has `product_id` (child tables
  reach it through their parent), every query filters by it, and a record of another product answers 404. A row may only point to rows of its own product. No
  organizations and no per-product staff: another team runs its own deploy.
- Per-product options live on the `fb_products` row (`settings JSON` with contract defaults), not in starter settings;
  global settings hold only the AI provider.
- Visitors (end users of the customer's product) are `fb_visitors`, never starter accounts. They belong to one product. Their tokens (one
  per browser, `fb_visitor_tokens`) are made by the browser and registered on the first write, never on a page view; they
  travel in the header `X-Feedback-Visitor` and are stored as `SHA-256(product_id:token)`; another product's token counts
  as none.
- Every reference to `users` is `ON DELETE SET NULL` (the starter refuses to delete a referenced account). A comment
  records `author_kind`, so a deleted author still shows as "Pengguna dihapus" or "Mantan anggota tim". Staff never vote. A conversation, vote, or post of another visitor answers 404.
- The widget is an iframe of `/widget/<slug>` loaded by the generated `/widget.js?p=<slug>`; calls from it are
  same-Origin and the loader calls no API. Do not add CORS or a `serverApi` prefix for it. Both sides check the
  `postMessage` origin; one matcher (CSP wildcard rules) serves the loader, `postMessage`, and `frame-ancestors`.
- The model is never called inside `Db` or inside a `write(...)`: turns run in the `FeedbackAgent` Durable Object and
  save through `Db` RPC methods.
- Citations and feedback cards come from tool results checked on the server, never from the model's text.
- WebSocket hooks never write. Every change is an HTTP route and a `write(...)` method; `afterWrite` sends change events
  (ids and `seq`), never message contents.
- The plugin owns the Durable Object `alarm`; all background work goes through `fb_jobs`.
- `fb_chunks` and its FTS table are written in the same write as the article and kept in backups; FTS tables store
  their own text (no `content=`). The only rowless table is `fb_rate`.
- A product's slug never changes after it is created.
- Whether an AI turn runs is decided in `Db` (`fb_agent_runs`, at most one `running` per conversation), never in
  `FeedbackAgent`.
- Markdown is rendered by the one sanitizing renderer; never store or render raw HTML.
