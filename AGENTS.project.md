# Feedback: project notes

Rules for this project branch (`usecase/feedback`). `AGENTS.md` (from `main`) still applies.

## Reading order

1. `docs/feedback/HANDOFF.md`: where the work stands and what is next.
2. `docs/feedback/SPEC.md`: what we build and the decisions behind it.
3. `docs/feedback/PLAN.md`: checklist, phase by phase.
4. `docs/feedback/prototype/index.html`: the interactive prototype (screens, copy, flows).

## Rules

- The idea follows FeedLog (MIT). Text adapted from it (prompt rules, tool descriptions) carries the MIT notice in a
  header comment. Never use the name, logo, or images of FeedLog in the product.
- One plugin, `src/features/feedback/`. RPC methods are prefixed `feedback`; tables `fb_`; migrations
  `feedback_NNNN_<what>`.
- Visitors (end users of the customer's product) are `fb_visitors`, never starter accounts. Their token travels in the
  header `X-Feedback-Visitor` and is stored hashed. A conversation, vote, or post of another visitor answers 404.
- The widget is an iframe of `/widget`; calls from it are same-Origin. Do not add CORS or a `serverApi` prefix for it.
- The model is never called inside `Db` or inside a `write(...)`: turns run in the `FeedbackAgent` Durable Object and
  save through `Db` RPC methods.
- Citations and feedback cards come from tool results checked on the server, never from the model's text.
- WebSocket hooks never write. Every change is an HTTP route and a `write(...)` method; `afterWrite` sends change events
  (ids and `seq`), never message contents.
- The plugin owns the Durable Object `alarm`; all background work goes through `fb_jobs`.
- `fb_chunks` and its FTS table are derived data (rowless) and are rebuilt by a job.
- Markdown is rendered by the one sanitizing renderer; never store or render raw HTML.
