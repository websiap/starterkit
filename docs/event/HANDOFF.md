# GelarEvent handoff (`usecase/event`)

GelarEvent ("Acara" until 0.3.2) is the app of `usecase/event`, worktree `../websiap-starterkit-event`. Read with
`AGENTS.md`, `AGENTS.project.md`, `docs/event/SPEC.md`, and `docs/event/PLAN.md` (progress, phase by phase).

## Where the work stands (2027-01-01)

The latest release is **0.4.4** (tag `event/v0.4.4`). GelarEvent migrations up to `event_0015` are frozen.

**Not released: 0.4.5.** Prepared locally on `usecase/event`, not pushed or tagged yet. Contains the starter update up to `main` `14b732e3f7` (no new migrations since `event/v0.4.4`) plus mobile-friendly tables:

- `src/features/event/app/attendees/AttendeesPage.tsx`: custom `mobileCards` card (`AttendeeCard`) so door check-in staff see `Sudah masuk` (with timestamp) when checked in, `AttendeeStatusBadge` (`Dibatalkan`, `Belum lunas`, ...) instead of `Belum masuk` when not checked in and status is not `active` (not repeated below), and `Belum masuk` with `Aktif` below otherwise; wraps names/emails with all actions/values preserved.
- `src/features/event/app/orders/OrdersPage.tsx`: default `mobileCards` card; long customer names and emails wrap below `sm` (`break-words sm:truncate` / `break-all sm:truncate`) while desktop stays identical.
- `src/features/event/app/PromoCodes.tsx`: collapses secondary columns (`Diskon`, `Berlaku untuk`, `Dipakai`, `Kedaluwarsa`) under the `Kode` cell below `sm` (`hidden sm:table-cell` / `sm:hidden`) while preserving `RowActions` and `canManage` gating.
- `src/features/event/app/Dashboard.tsx` & `src/features/event/app/EventSettings.tsx`: fixed 360 px horizontal overflow (`[&>*]:min-w-0` on Dashboard grid; `min-w-0` on EventSettings `<fieldset>` and `break-all sm:truncate` on SEO URL preview); desktop unchanged.
- Starter UI changes since `event/v0.4.4`: larger touch targets (`--control-h: 2.75rem`), higher-contrast input borders, `FileUpload` on `Brand`, `StatusBadge` + `info` tone, `DataTable` mobile cards and empty/error wrapping outside `overflow-x-auto`, 404 active nav fix, and immutable caching for `/assets/*`.
- `src/project/release-notes.md` has `## 0.4.5` at the top (no database migration warning because no migrations were added).

Earlier work (0.4.4): starter update up to `main` `38c03d5139` with migration `mcp_0004_token_names` (covered by `src/features/event/upgrade.test.ts`), acting admin password confirmation for admin changes, password-change rate limiting, DataTable pending URL fix, and MCP connection improvements. GelarEvent has no `tools.ts` in `src/features/event/` and `notes` is disabled, so connected AI assistants only get `auth.me`.

Earlier work (0.4.3):

- Petugas read a ticket and Pengaturan acara without anything to change; before, the ticket had a "Simpan" the server refused.
- No form drops input without asking: Batal, X, Esc, a click outside, Back, a link, closing the tab. `app/Unsaved.tsx` has the
  one guard of a page (`UnsavedGuard`; the router takes one blocker), `useUnsavedForm`, and `FormDialog` for small forms.
- Saving one section of Pengaturan acara keeps the input of the others, and never writes older settings over newer ones.

Not tried in a real browser/device: a real phone, Safari or Firefox, a real SMTP server, a real Duitku payment, a login with a real Google account.

## Next

1. The user reviews 0.4.5, then pushes and tags `event/v0.4.5` (each only when asked).
2. Optional follow-up: consider a mobile layout for `reports/ReportView.tsx` (820/318 at 360 px).
3. Stage 2 of phase 12, only when the user picks it: postponing without a new date; moving one buyer to another date.

## What exists

- **Phase 13** in short: `waitingRefunds` in `refunds.ts` (in `cache.ts` until the next write) feeds `app/WaitingRefunds.tsx`.
  `refund-notice.ts` mails the organizer: the address in the Kontak setting, else Pengelola with a Google login; at most one
  email per address per hour, the rest gathered in the one that waits; the outbox's `ref` holds the order ids. It runs after
  `eventDeclineOrder` saved the request, in its own transaction. `layoutMail` (`mail-templates.ts`) lays out a mail without a
  template. `FixedDialog.tsx` is the dialog with a fixed title and buttons, also
  used by the public order page (`site.css` scans it; keep admin imports out of it).
- **Phase 12** in short: `date-changes.ts` (numbers, `moveDates`, `cancelDates`, the WhatsApp list), `notices.ts` (what an
  order shows, worked out from `event_date_changes`; moving never writes to orders), `refunds.ts` ("Tidak bisa hadir", the
  destination), `queueChangeMails` in `mails.ts` (the alarm queues 50 orders per step). Every change of a date's time goes
  through `moveDates`, which refuses a date with orders without the organizer's answers. UI:
  `app/schedule/DateChangeDialogs.tsx` (`useMove`), `app/schedule/DateChanges.tsx`, `site/ScheduleChange.tsx`. The refund
  destination is read only by `/api/admin/acara/:id/pesanan/:orderId/tujuan-refund`: never add it to `OrderDetail`.
- **Cancelling a one-off event** is cancelling its only date: `CancelDatesDialog` and `jadwal/massal`, no path of its own.
  `EventSummary.cancelled` (workspace) and `PublicEvent.cancelled` (event page) say so. A reason is required when there are
  orders, for dates too. An order ended that way keeps the date it was cancelled on (`closedBy().times`), also when the event
  gets a new date. A recurring event has no such button: Zona bahaya points to Jadwal.
- **From 0.3.3**: only the visible name is GelarEvent; the technical names stay (Worker `acara`, `AcaraDb`, `acara-files`,
  routes, order codes `AC-`). The starter names the session cookie after the app, so `src/project/worker.ts` (`main` in
  `wrangler.jsonc`) still accepts `acara_session`.
- **From 0.3.2**: nobody joins the team by signing up: `src/project/settings.overrides.ts` hides `auth.publicSignup` and
  migration `event_0013_close_signup` deletes a saved value (`team-access.test.ts`). The price on the front page's cards
  counts only tickets a visitor can buy now or later: `entryPrices` (`availability.ts`), `eventPrices` (`checkout.ts`),
  `entryLabel` (`format.ts`), held units cached per event (`stock` in `cache.ts`), `entry-price.test.ts`. The Backup page
  says that images are not in the file (`admin/BackupNote.tsx`).
- Build a release package in a clean clone, not here: `scripts/release.ts` runs a preview on the folder's local data.
- Phases 0–11 (and 12, above) are done and tested: events, recurring schedules, tickets (1); public pages, free checkout, order page,
  QR tickets (2); Duitku and transfer manual (3); orders and attendees for organizers (4); check-in (5); dashboards and
  reports (6); taxes and fees, kuota bersama, promo codes, registration questions (7); page design and SEO (8), ticket design (9), order emails (10), bulk manual orders (11). All tests pass; `bun run check`
  is clean; `bun run init-project --check` is OK.
- Phase 8 (page design and SEO) is done and checked in a browser. R2 binding `FILES` → `acara-files` (approved by the
  user); images are compressed in the browser. R2 is not reset between tests (design.test.ts compares with the keys
  present before each test). `design.ts` (Durable Object), `media.ts` (Worker: upload, serve, delete unused),
  `app/DesignPage.tsx`, `admin/OrganizerPage.tsx`, migration `event_0010`.
- Phase 9 in short: `app/TicketDesignPage.tsx`, `ticketLook`/`ticketSample` in `design.ts`, `TicketCard` in
  `site/TicketPage.tsx`, sample page `/acara/:slug/contoh-tiket` (staff only). Stored in `events.design` under `ticket`;
  `store()` in `design.ts` keeps the page's and the ticket's design apart. Follows Hi.Events' ticket designer (logo,
  accent, date, footer text), which is a form, not a drag and drop editor.
- Phase 10 in short: `mails.ts` queues in the write that changes the order, with the template of the event, else of all
  events, else built in (`mail-templates.ts`); `afterWrite` in `plugin.ts` sets the alarm;
  `runAlarm` delivers. A `steps` method that queues mail must call `scheduleMail` itself (`afterWrite` skips it). Not yet
  tried with a real SMTP server from this project.
- Phase 11 in short: Tambah massal (`bulk-orders.ts`, `app/orders/BulkOrderSheet.tsx`, `app/orders/people.ts`). The
  sidebar groups are `nav` in `src/project/config.ts`.
- Phase 7 in short: `pricing.ts` (pure: charges, discounts), `taxes.ts`, `groups.ts`, `promos.ts`, `answers.ts` (pure:
  question rules), `questions.ts`; UI in `admin/TaxesFees.tsx`, `app/CapacityGroups.tsx`, `app/PromoCodes.tsx`,
  `app/Questions.tsx`, `app/QuestionField.tsx` (also used by checkout: `site.css` scans it), `app/AnswersSection.tsx`.
  Migrations `event_0006`..`0009`.
- Decisions taken in phase 7 (tell the user if they ask): taxes apply after the discount and a free line stays free;
  a kuota bersama counts per date; a discount code for all tickets also unlocks promo-only tickets; a code counts as
  used while its order holds tickets; staff editing answers replace the whole set for that order or attendee and are
  not held to "wajib".
- Demo data: the user's dev server (5173) holds the demo seeded by the older script (organizer "Ruang Tumbuh", 8 events, ~90 orders, 2
  check-ins on the Workshop). Admin `admin`; ask the user for the password, do not write it down. Reseed elsewhere with
  `SEED_USER=… SEED_PASSWORD=… bun run seed:demo [url]` (skips events that already have orders, by title:
  two titles changed in 0.3.2, so on the old demo it adds those two again).
- The UX follows Hi.Events (studied at `~/.opensrc/repos/github.com/HiEventsDev/Hi.Events/develop`; `opensrc path
  HiEventsDev/Hi.Events` fetches it). Copy no code, copy text, or styles; never open its `ee/` folders. A quick way
  to learn a screen: `grep -oh "t\`[^\`]*\`"` over its component folder lists its strings.

## Decisions taken with the user

- The refund email goes to the public Kontak address; a separate private field is a later option (2026-12-27).
- Worker `acara` (class `AcaraDb`), app name GelarEvent (2026-12-26), public event path `/acara/:slug`.
- Duitku for online payments; transfer manual as an option per event; order emails over the organizer's own SMTP, optional (the buyer always
  has a private order link); recurring events from the start; community scale.
- Components other usecases could reuse go to `src/ui/` on `main` first, then get merged into the branch.
- Organizer UX mirrors Hi.Events too, not only the buyer's flow.
- The user asks for commits and pushes explicitly; each phase so far ended with "commit dan push".

Decided by us during phases 4–5 (the user saw them in the summaries and did not object):
- Organizer-side writes are Pengelola only (`/api/admin/...`); Petugas read orders and attendees and check people in.
- Check-in staff without an account use the list's link plus a six-digit access code; it opens a 7-day session.
  Resetting the code signs those sessions out. Signed-in staff skip the code.
- QR scanning: the browser's `BarcodeDetector`, else `jsqr` (dependency) loaded on demand (Safari).
- A list for every date of a recurring event admits a ticket on its own day (12 h before to 6 h after the date).
- A Duitku payment that lands after the organizer cancelled the order makes it `needs_refund`.

## Code map (all in `src/features/event/`)

- `schema.ts` migrations `event_0001`..`0015` (append only). `contract.ts` shared types and parsers.
- Server (Durable Object, synchronous): `events.ts`, `dates.ts`, `tickets.ts`, `checkout.ts` (public data, reserve,
  details, lookup, expiry, buyer renames), `payments.ts` (step 3, callback, alarm, mark paid, order sockets),
  `duitku.ts`, `orders.ts` and `attendees.ts` (organizer lists, CSV, actions), `checkin.ts` (lists, link sessions,
  scan, search, stats, check-in sockets), `capacity.ts` (do units fit, ignoring buyer-only limits), pure
  `recurrence.ts`, `availability.ts`, `pricing.ts`, `format.ts`, `csv.ts`, `holds.ts`, `reports.ts` (dashboards and reports).
- `plugin.ts`: RPC list, `alarm`, `init`/`fetch`/WebSocket hooks (order status and check-in sockets),
  `rowlessTables` (`event_rate`, `event_checkin_sessions`), `serverApi` `/api/webhook/duitku`.
- Organizer UI: `app/` (workspace, dashboard, settings, `tickets/`, `schedule/`, `orders/`, `attendees/`,
  `checkin/`), `admin/Payments.tsx`.
- Public UI: `site/` (own document `Document.tsx`, stylesheet `site.css`, React island `main.tsx` choosing a screen by
  `data-page`); the check-in app is `site/checkin/`.
- Routes: reads `/api/acara/...`, writes `/api/admin/acara/...`, public `/api/publik/...` (`access = 'public'`).
- Tests next to the plugin: `events`, `tickets`, `recurrence`, `checkout`, `payments`, `orders`, `checkin`, `reports`,
  `taxes`, `groups`, `promos`, `questions`, `design`, `mails`, `bulk-orders`, `entry-price`, `team-access`, `reschedule`, `refund-notice`, `release-notes`.
- `scripts/seed-event-demo.ts` (`bun run seed:demo`): demo data through the API.

## Things that cost time (do not rediscover)

- **zsh**: quote paths with `[id]` (`mkdir -p "routes/api/acara/[id]"`) and URLs with `?`
  (`chrome-devtools-axi open '…?checkin=in'`); use `${B}:path` not `$B:path` in `git show`.
- **Tailwind in dev** only sees a new folder after the dev server restarts. Plugin components must live under
  `app/`, `admin/`, or `routes/` (or `site/`, scanned by `site.css`).
- **SQL parameters**: do not mix `?` and `?N` in one statement. `listPage` puts `base.params` first; a derived table
  (`FROM (SELECT …) AS o`) works as its `table` when it has no parameters of its own (use `strftime(... 'now')`).
- **Tests**: `call(path, { ip, headers })` sets `CF-Connecting-IP` and extra headers. `vi.spyOn(globalThis, 'fetch')`
  reaches the Durable Object, but build the Response inside the mock; one made in the test context fails silently.
- **`declare module '@/server/db'`** at the end of `plugin.ts`: removing it makes every `database(env).event*` a
  TS2339 error that looks like a circular type. It is not.
- **Lock classes**: a method with no network call is `write(...)` even if async (rate counters and sessions too);
  `steps(...)` only when it calls the network between writes (`tests/backup-lock.test.ts` catches mistakes).
- **Settings**: section ids are lowercase with dashes; `pattern` is a RegExp. Settings API:
  `PUT /api/admin/settings/<section> { changes }`.
- **Read-only pages**: `<fieldset disabled>` does not stop a Radix Select in Chrome; give each Select `disabled` too.
- **UI**: a dialog opened from a sheet must render inside `SheetContent`, or using it closes the sheet. Requests with
  `request()` invalidate every query, so lists refresh after writes without manual reloads.
- **Unsaved input**: a new form uses `FormDialog`, or `useUnsavedForm` with `FormSheet`; never `useUnsaved` inside
  `EventWorkspace` (a second blocker silently replaces the first). After creating or deleting, leave with `useLeave`. On the
  two design pages a changed colour adds a step inside the preview frame, so the first Back stays on the page (nothing is lost).
- **Browser checks**: `playwright-core` with the Chromium in `~/.cache/ms-playwright` works when `chrome-devtools-axi` is not
  installed. With `chrome-devtools-axi`: sign in with `fetch('/api/auth/login', …)` through `eval`, then `open`
  the page (filling the login form is flaky). Refs go stale after every snapshot or fill; set React inputs with the
  native value setter plus an `input` event; click through `eval`. The automation browser has no camera permission.
  `open` to another SPA path of the same page sometimes does not navigate: use `eval "location.href='/app/...'"`.
  If you log out to test the access-code flow (`POST /api/auth/logout`), sign back in afterwards.
- **Dev server for checks**: the user's own server (5173) is fine to use for reads and demo writes. For isolated data:
  `git worktree add --detach ../fhrc-event HEAD`, copy `.dev.vars`, `bun install`, `bunx vite --port 5181`; carry
  uncommitted work with `git diff HEAD | git -C ../fhrc-event apply` plus the untracked files under `src/`. Afterwards
  kill it, delete the copied `.dev.vars`, and remove the worktree. Never kill the user's server; tell them to restart it
  (needed after new folders or migrations).
- **Deleting data** on the user's dev server: the permission classifier refuses broad deletes ("every event without
  orders"). Scope to what you created, by exact title or name.
- **`main`**: changes there need `bun run check-branches` before push. `usecase/installer` and `usecase/qris-bridge`
  fail its identity check for reasons that predate this work; a backup test there is flaky under load.

## Open items

- `bun run seed:demo` fails since its hardcoded event dates have passed (2026-12): make them relative to today.
- Real-device check of the camera scanner, especially an iPhone (Safari uses `jsqr`); USB scanner mode with real
  hardware.
- Duitku is only tested with mocks: try QRIS, POP, and the callback in sandbox on a deployed Worker.
- A card's price leaves out taxes and fees, also when the event shows prices including them (the event page adds them).
- An unpaid order already has a printable ticket marked BELUM LUNAS (known, the user has not decided).
- Covers, R2, page design: phase 8. Real-device check of step 2 with many questions on a phone. Offline check-in: "Later".
- `main` README lists usecase branches; `usecase/event` is not listed yet (a small `main` change, with
  check-branches).
- `docs/event/` and this file are the record; `.claude/` and `docs/ai-agent-product/` are the user's untracked files:
  never stage them (stage explicit paths only).
