# Ruang Tim: project notes

Rules for this project branch (`usecase/ruangtim`). `AGENTS.md` (from `main`) still applies.

- The spec is `docs/ruangtim/SPEC.md`; progress is in `docs/ruangtim/PLAN.md`. Read both before changing anything.
- Licence boundary: the product idea follows Cicle, but copy no code, markup, styles, copy text, icons, or screenshots
  from it, and never use the names "Cicle" or "Mincle" in the product.
- One plugin, `src/features/ruangtim/`. RPC methods are prefixed `ruangtim`; tables are prefixed `rt_`; migrations
  are named `ruangtim_NNNN_<what>`.
- Access is decided only by `access.ts` (`effectiveRole`, `can`). Every item read or write takes `userId` and checks
  access in the same synchronous block as the write. An item the user cannot see answers 404.
- The company role lives in `rt_members.role`; `users.role` (`admin`/`member`) is derived from it and written only by
  the plugin, in the same transaction.
- WebSocket hooks never write. Every change goes through an HTTP route and a `write(...)` method; `afterWrite` sends
  change events, never item contents, and only to sockets whose user may see the item.
- The plugin owns the Durable Object `alarm`. All background work goes through `rt_jobs`.
- Rich text is TipTap JSON validated by `richtext.ts`; never store or render raw HTML.
- Files live in R2 (`FILES`), never in SQLite; downloads go through the authenticated route.
