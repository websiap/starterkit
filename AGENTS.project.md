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
- Routes pass the session's user id (`c.get('user').id`); server code turns it into a `Person` with `personOf`
  (`person.ts`) inside the same `transactionSync` as the check and the write. Never trust a role sent by the client.
- Accounts are created only by the plugin: the Super User through `afterWrite` after the starter's `register`, everyone
  else by joining an invitation. The starter's users page and API are replaced (`replace` in `src/project/config.ts`).
- Whatever gives somebody an admin account (a role, a password, an invitation link) goes through `confirmPlan`
  (`own-password.ts`): the checks run, then the acting admin's own password, then the same checks again in the
  transaction that writes. In the browser, show the starter's `OwnPasswordField` in the same cases (`makesAdmin`).
- Company role labels (UI): Super User (`owner`), Administrator (`admin`), Manager, Kontributor (`contributor`),
  Anggota (`member`). The starter's `roleLabels` (Pengelola, Anggota) only show on Pengelolaan's starter pages.
- Room and card access goes through `scope.ts` (`roomScope`, `cardScope`, `writableCard`); a card's creator and its
  members count as owners of it. Check everything before the first write: returning a `Failure` does not roll back.
- Positions are fractional (`positions.ts`, `positionIn` in `boards.ts`); never renumber by hand.
- Card `complete_type` follows the list the card enters (and a list's type change updates its cards); reports read
  the card.
- React class names belong in `.tsx` files (Tailwind does not scan `.ts`).
