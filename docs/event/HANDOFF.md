# Handoff: event management (`usecase/event`)

Notes for the next session. Read with `AGENTS.md`, `AGENTS.project.md`, `docs/event/SPEC.md`, and
`docs/event/PLAN.md` (progress, phase by phase). Written 2026-11-18, at `cbcc24c` (pushed).

## Where things stand

- Phases 0–3 are done, tested, and pushed: events, recurring schedules, tickets (phase 1); public pages, free
  checkout, order page, QR tickets (phase 2); Duitku and transfer manual payments (phase 3). 330 tests pass.
- **Next: phase 4** (orders and attendees for organizers): Pesanan page (toolbar, filters, table, order sheet with
  items, attendees, answers, internal notes, timeline from `event_order_log`), Tandai lunas, Batalkan, Catat refund,
  edit buyer data, copy/WhatsApp order link, CSV; Buat pesanan manual / Tambah peserta (capacity override, logged);
  Peserta page and sheet; buyers edit attendee names from their order page. See PLAN.md phase 4 and SPEC.md
  "Pesanan", "Peserta".
- The UX follows Hi.Events (studied at `~/.opensrc/repos/github.com/HiEventsDev/Hi.Events/develop`; `opensrc path
  HiEventsDev/Hi.Events` fetches it). Copy no code, copy text, or styles; never open its `ee/` folders. A quick way
  to learn a screen: `grep -oh "t\`[^\`]*\`"` over its component folder lists its strings.

## Decisions taken with the user

- Worker `acara` (class `AcaraDb`), app name "Acara", public event path `/acara/:slug`.
- Duitku for online payments; transfer manual as an option per event (added by us, user did not object); no email
  for now (the buyer keeps a private order link); recurring events from the start; community scale.
- Components other usecases could reuse go to `src/ui/` on `main` first, then get merged into the branch.
- Organizer UX mirrors Hi.Events too, not only the buyer's flow.

## Code map (all in `src/features/event/`)

- `schema.ts` migrations `event_0001`..`0003` (append only). `contract.ts` shared types and parsers.
- Server (Durable Object, synchronous): `events.ts`, `dates.ts`, `tickets.ts`, `checkout.ts` (public data,
  reserve, details, lookup, expiry), `payments.ts` (step 3, callback, alarm, mark paid, sockets), `duitku.ts`,
  pure `recurrence.ts`, `availability.ts`, `pricing.ts`, `format.ts`, `holds.ts` (`HOLDS`: which orders keep units).
- `plugin.ts` RPC list, `alarm`, `init`/`fetch`/WebSocket hooks, `serverApi` `/api/webhook/duitku`.
- Organizer UI: `app/` (workspace, dashboard, settings, `tickets/`, `schedule/`), `admin/Payments.tsx`.
- Buyer UI: `site/` (own document `Document.tsx`, stylesheet `site.css`, React island `main.tsx` and screens).
- Routes: reads `/api/acara/...`, writes `/api/admin/acara/...`, public `/api/publik/...` (`access = 'public'`).

## Things that cost time (do not rediscover)

- **zsh**: quote paths with `[id]` (`mkdir -p "routes/api/acara/[id]"`), and use `${B}:path` not `$B:path` in
  `git show` (zsh reads `$B:s` as a modifier).
- **Tailwind in dev** only sees a new folder after the dev server restarts. Plugin components must live under
  `app/`, `admin/`, or `routes/` (or `site/`, scanned by `site.css`).
- **Tests and fetch**: `vi.spyOn(globalThis, 'fetch')` reaches the Durable Object, but build the Response inside the
  mock (`mockImplementationOnce(async () => Response.json(...))`); a Response made in the test context cannot be
  read from the object's request context and fails silently.
- **`declare module '@/server/db'`** at the end of `plugin.ts`: removing it makes every `database(env).event*` a
  TS2339 error that looks like a circular type. It is not.
- **Lock classes**: a method with no network call is `write(...)` even if async; `steps(...)` only when it calls the
  network between writes (`tests/backup-lock.test.ts` catches mistakes).
- **Settings**: section ids are lowercase with dashes; `pattern` is a RegExp.
- **Browser checks** with `chrome-devtools-axi`: refs go stale after every snapshot; React inputs need the native
  value setter plus an `input` event; clicking through `eval` (`button.click()`) is the reliable way.
- **Dev server for checks**: `git worktree add --detach ../fhrc-event HEAD`, copy `.dev.vars`, `bun install`,
  `bunx vite --port 5181`; its `.wrangler` data is separate. Afterwards kill it, delete the copied `.dev.vars`, and
  remove the worktree. The user's own dev server (port 5173, main checkout) went stale when branches switched under
  it: tell them to restart it, do not kill it.
- **`main`**: changes there need `bun run check-branches` before push. `usecase/installer` and
  `usecase/qris-bridge` fail its identity check for reasons that predate this work (each edits one doc from `main`);
  a backup test there is flaky under load (re-run that branch alone).

## Open items

- Duitku is only tested with mocks: try QRIS, POP, and the callback in sandbox on a deployed Worker.
- Organizer page cards show "Gratis" for events whose only priced ticket is a donation.
- Covers, R2, page design: phase 8. Questions, promo codes, taxes and fees, shared capacity: phase 7.
- `main` README lists usecase branches; `usecase/event` is not listed yet (a small `main` change, with
  check-branches).
- `docs/event/` and this file are the record; `.claude/` and `docs/ai-agent-product/` are the user's untracked files:
  never stage them (stage explicit paths only).
