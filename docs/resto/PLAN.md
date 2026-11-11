# Restaurant POS Plan and Tracking

Spec: [SPEC.md](./SPEC.md). Update this file in the same commit as the work it tracks. `spec.html` is a visual aid; when it disagrees with SPEC.md, SPEC.md wins.

## How to resume

1. Read SPEC.md, then the first unchecked step below.
2. `git log --oneline` shows the last finished step (each step ends with one or more commits named after it, prefix `resto:`).
3. Run `bun install && bun run check && bun run test && bun run build` before continuing. If one of these fails on a clean tree, fix that first.
4. Add short notes under **Log** when a decision changes or something surprising happens.

Rules for every step:
- Keep `check`, `test`, and `build` green at the end of the step.
- New behaviour goes test-first: write the failing test, watch it fail, then implement.
- No `Co-Authored-By` lines in commits.
- No remote deploy, secret change, or push without asking the user.
- Work on `usecase/resto`. Merging from `main` is a separate step that needs the user's go-ahead.
- Migrations are append-only. Never edit an entry that has been committed; add a new `resto_000N_*` entry instead.
- Every server function resolves access first (step 1), re-reading membership from the database. Never trust a company, outlet, or record id from the client.
- Code, comments, docs, and commits are in English. UI text and API error messages are in Indonesian.

## Decisions

- **Durable Object class stays `Db`** (single database object, per SPEC). Rename is a later project-setup concern.
- **Feature layout:** `src/features/resto/` with domain files (`contract.ts`, `scope.ts`, `company.ts`, `outlet.ts`, `catalog.ts`, `menu.ts`, `bills.ts`, `fulfillment.ts`, `settlement.ts`, `reports.ts`, `audit.ts`) and `app/` for pages. No barrels, no controller/service/repository layers.
- **Contracts:** hand-written `parseX(value: unknown): X | null` like `src/features/notes/contract.ts`. No zod.
- **Scope guard:** `access(sql, userId, target)` returns `{ companyId, outletId?, role } | null`, called first inside every resto server function. `null` → 404 (also for cross-scope ids), role too weak → 403.
- **URLs:** `/api/resto/companies/:companyId/...` (catalog, outlets, members) and `/api/resto/outlets/:outletId/...` (menu, tables, bills, queues, reports). Company creation only at `/api/admin/resto/companies` (starter-admin folder guard, re-checked inside the server function with `administrator()` from `features/auth/server`). Client pages live under `/app/resto/:outletId/...`; an invalid outlet shows the selector, never another outlet.
- **Migrations:** `resto_0001_company` (companies, outlets, memberships, outlet staff, audit), `resto_0002_outlet_setup` (stations, station assignments, tables), `resto_0003_catalog_menu`, `resto_0004_bills`, `resto_0005_settlement` (settlements, payments, receipts, operations, bill counters), `resto_0006_live_events` (event table and triggers, step 8).
- **Concurrency:** preconditions are checked in the same `transactionSync` that applies the change, via `UPDATE ... WHERE id = ? AND status = ? RETURNING`. Zero rows → 409 with the current state. Operation keys live in `resto_operations(outlet_id, key, kind, payload_hash, result)` for new bill, split, and settlement. No `await` between a check and the write that depends on it.
- **Bill numbers and dates:** `OUTLETCODE-YYYYMMDD-NNNN` from `resto_bill_counters(outlet_id, local_date)`, with the date computed via `Intl` in the outlet's timezone. Settlements store `business_date` (outlet-local) so reports and the timezone lock stay consistent.
- **Money:** `parseMoney` and `parseQty` in the contract (safe integers, explicit caps). Totals are computed on the server from item snapshots only.
- **Freshness (AC-14):** hibernatable WebSockets carry invalidation notices only, never data. A notice makes the client refetch through the normal access-checked API, so nothing leaks over the socket. Pattern and tests to copy: `usecase/gobiz-bridge` (`src/server/live.ts`, `src/routes/api/live.ts`, `src/features/live/app/live.ts`, `tests/live.test.ts`). Details:
  - One socket per tab and active outlet at `/api/resto/outlets/:outletId/live`. The Worker route checks the session and `Origin` (a handshake is a GET, so the middleware's write check does not cover it), then asks the Durable Object `canListen(userId, outletId)` (uses `access()`), then upgrades with tags `outlet:<id>` and `user:<id>`.
  - Triggers on `resto_bills`, `resto_bill_items`, and `resto_payments` fill `resto_live_events` (with `outlet_id`); `Db` flushes them to the tagged sockets after every write and deletes them, so no mutation can forget to notify. Message shape: `{ outletId, kinds: ('queue' | 'bill' | 'table')[] }`.
  - Pings use `setWebSocketAutoResponse` so idle sockets never wake the object. Closing sockets tagged `user:<id>` when a membership is deactivated or changed.
  - Client: reconnect with backoff (1 s to 30 s), full `invalidateQueries()` on open to catch up, "Live" badge. Slow polling (30 to 60 s, paused while the tab is hidden) remains only as fallback while the socket is down, plus a visible stale/error banner.
  - Naming avoids merge clashes with `usecase/gobiz-bridge` and `usecase/catatbareng`: `src/features/resto/live.ts`, not `src/server/live.ts` or `/api/live`.
- **Company-admin account creation:** reuse the starter's user-creation path (temporary password, `must_change_password`); never reset an existing account's credentials. Confirm the exact function in `features/auth/server.ts` at step 2.

## Steps

### 0. Preparation
- [x] SPEC.md, `spec.html`, and this PLAN.md written and agreed.
- [x] Baseline `bun install && bun run check && bun run test && bun run build` is green on a clean tree.
- [x] `tests/resto-helpers.ts` skeleton (`member()` now; `setupCompany()` is finished in step 2, see Log): `setupCompany()` returning a company, outlets A and B, and one logged-in account per role (admin, supervisor, cashier, waiter, kitchen) built on `bootstrapAdmin` and the member pattern in `tests/authz.test.ts`.
- [x] Note in Log which starter files will conflict on merges (`src/server/migrations.ts`, `src/server/db.ts`, nav arrays in `src/app.tsx`).

### 1. Foundations (AC-02, AC-03, AC-15)
- [x] `src/server/migrations.ts`: append `resto_0001_company` (companies, outlets with unique `(company_id, code)` and timezone, company memberships with active flag, outlet staff assignments with one role each, audit events). Foreign keys to `users(id)`; no change to `users.role`.
- [x] `src/features/resto/contract.ts`: roles, enums, id parser (`/^[1-9]\d{0,15}$/`), `parseMoney`, `parseQty`, shared types.
- [x] `src/features/resto/scope.ts`: `access()` per Decisions, plus a role-check helper. Reads active membership on every call.
- [x] `src/features/resto/audit.ts`: `writeAudit(sql, event)` with company, outlet, actor, entity, action, reason; never stores passwords or tokens.
- [x] `Db` delegation lines and one throwaway-free route (`GET /api/resto/me`: authorized companies and outlets for the current user).
- [x] Tests (`tests/resto-scope.test.ts`): global admin alone gets no restaurant access, unknown and foreign ids return 404, weak role returns 403, deactivated membership blocks the next request with a still-valid session, existing migrations and data survive (`tests/migrations.test.ts` stays green).

### 2. Company, outlets, memberships (AC-03, AC-04)
- [x] `company.ts` + `POST /api/admin/resto/companies`: starter admin only, assigns the first company admin; a freshly signed-up account cannot create one even when none exists.
- [x] Outlet create/edit (company admin); code unique within company; outlet cannot change company.
- [x] Memberships: create account or assign an existing account, set role per outlet, kitchen role needs stations later (step 3), deactivate. Last active company admin cannot be removed or demoted. Supervisors cannot grant roles or touch other outlets.
- [x] Audit: company creation, membership, role changes.
- [x] UI: outlet selector in the `/app` shell and `Workspace` context (active outlet always visible); company admin pages for outlets and members. Indonesian text.
- [x] Tests: AC-03 (switching companies and outlets, revocation), AC-04 (last admin, rejected changes leave no partial writes), supervisor limits, audit rows exist.

### 3. Outlet setup (AC-04, AC-12 part)
- [x] Migration `resto_0002_outlet_setup`: kitchen stations (unique name per outlet), kitchen staff station assignments, tables (unique label per outlet, optional area/capacity), active/archived flags. Also adds receipt header/footer columns to outlets and a `detail` column to the audit table.
- [x] `outlet.ts` and `setup.ts`: stations, tables, assignments (company admin and the outlet's supervisor), receipt identity, timezone change (company admin; rejected once the outlet has a bill via `blockers.ts`, which returns false until step 5).
- [ ] Archive rules: cannot archive an outlet, station, or table with unfinished assigned work. The checks are called (`blockers.ts`) and answer 409, but they return false until steps 5 and 6 provide bills and items; add their tests then.
- [x] UI pages for stations, tables, kitchen assignments, receipt text (`/app/resto/o/:outletId/config`), plus timezone and active state in the company outlet dialog.
- [x] Tests (`tests/resto-setup.test.ts`, 20 tests): references must belong to the selected outlet, uniqueness scoped per outlet, supervisor of A cannot act in B, audit for assignment, timezone, archive, and receipt changes.

### 4. Catalog and outlet menu (AC-01, AC-02, AC-04)
- [x] Migration `resto_0003_catalog_menu`: categories, products, modifiers, product-modifier assignments (company scope); outlet menu entries (price, availability, station or skip-kitchen); outlet modifier offers with a local price. Composite foreign keys make cross-company and cross-outlet references impossible even by direct SQL.
- [x] `catalog.ts` and `menu.ts`: company admin manages the catalog; admin/supervisor manages the outlet menu; cashiers read it. Publishing needs an active product and an active station unless skip-kitchen.
- [x] Modifier rules: required and default flags per product assignment, archive instead of delete. The order-time checks (assigned, offered and available at the outlet, no duplicates, required satisfied) belong to step 5, which reads these tables.
- [x] Audit menu and price changes (old and new values in `detail`).
- [x] UI: `/app/resto/c/:companyId/catalog` (company) and `/app/resto/o/:outletId/menu` (outlet), linked from the outlets page and the outlet landing page.
- [x] Tests (`tests/resto-catalog.test.ts`, `tests/resto-menu.test.ts`, 23 tests): AC-01 (same product, different prices and stations at A and B, editing A leaves B unchanged), foreign-company and foreign-outlet references rejected without writes, guessed ids return 404, DB-level key checks.

### 5. Bills core (AC-05 part, AC-10 part, AC-12 part)
- [ ] Migration `resto_0004_bills`: bills (financial status, service type and mode, table reference, customer name, notes, creator, closure actor/time), bill items (snapshots of product/modifier names and prices, station, status, reason), bill counters, operations table.
- [ ] `bills.ts`: create bill (operation key) with the daily number from the outlet timezone; add/edit items only while `OPEN` and before production; server validates modifiers (assigned, published, available, no duplicates, required satisfied); cancel item before settlement with audit; cancel bill rules; assign/move table (same outlet, active); occupancy derived from non-canceled, unclosed bills.
- [ ] Timezone lock enforced now that bills exist.
- [ ] UI: cashier screen (table board, order entry, bill view).
- [ ] Tests: snapshots survive later price edits, concurrent bill creation gives unique numbers, local-midnight boundary resets the sequence, stale edits return 409, items on another outlet's bill return 404.

### 6. Fulfillment, void, split (AC-05, AC-07, AC-10, AC-11, AC-14, AC-16)
- [ ] `fulfillment.ts`: the transition table from the SPEC as one lookup (state, next state, allowed roles, settlement condition); submit with prepaid-must-be-settled rule; skip-kitchen goes `ADDED` → `READY`; kitchen role limited to assigned stations; reasons required where specified; stale or skipped transitions return 409.
- [ ] Void rules: before settlement removes the amount from the total; after settlement (paid void) keeps total, payments, receipt, and sales unchanged and is flagged for reporting; supervisor/admin only.
- [ ] Split: whole lines only, `OPEN` and unsettled, new numbered bill (operation key), items keep identity and state, no kitchen duplicates, rejects canceled/void items and an empty source.
- [ ] Kitchen queue per station (oldest submission first) and waiter ready list (grouped by table, or by bill for takeaway).
- [ ] UI: kitchen screen, waiter screen, touch-friendly controls, statuses distinguishable without color. Until step 8 lands they refetch on a short `refetchInterval`; step 8 replaces that with live notices.
- [ ] Tests: every row of the state table (allowed and rejected), cashier and kitchen cannot void, wrong-station kitchen rejected, retried transition returns 409 with current state and applies once, second-device refresh test.

### 7. Settlement, closure, receipts (AC-06, AC-08, AC-09, AC-11, AC-12)
- [ ] Migration `resto_0005_settlement`: settlements, payment allocations (append-only, no update or delete path), receipt snapshots, `business_date`.
- [ ] `settlement.ts`: server-computed total; allocations must sum exactly; cash tender and change kept apart from sales; zero-total nonempty bill settles with no allocation; idempotent by operation key; allocations, paid status, receipt, and audit in one `transactionSync`.
- [ ] Closure: settled and every live item delivered; individual close by cashier/supervisor/admin; table release closes all eligible bills together and records the waiter as actor, otherwise changes nothing and explains what remains.
- [ ] Receipt page for browser print and reprint from the stored snapshot only.
- [ ] UI: payment dialog with several methods, receipt/print page, close and release actions.
- [ ] Tests: AC-08 negatives (under, over, negative, fractional, malformed, unauthorized), parallel settlement of one bill through RPC records one sale, rollback leaves no allocations, same key with another payload rejected, edits after settlement fail and a new bill is used, prepaid table stays occupied, reprint equals the original snapshot.

### 8. Live updates (AC-14)
- [ ] Migration `resto_0006_live_events`: `resto_live_events(seq, outlet_id, kind)` and triggers on `resto_bills`, `resto_bill_items`, `resto_payments` (kind `queue`, `bill`, or `table`; resolve `outlet_id` through the bill for items and payments).
- [ ] `src/features/resto/live.ts`: tags (`outlet:<id>`, `user:<id>`), `accept()` building the `WebSocketPair` with `ctx.acceptWebSocket(server, tags)`, `flush()` (read events, delete them, send one grouped notice per outlet), `enableAutoPong()`, `closeUser(userId)`.
- [ ] `Db`: `fetch()` for upgrades only, `enableAutoPong` in the constructor, `flush` after every resto write (one `done()` wrapper like gobiz-bridge), `canListen(userId, outletId)` delegating to `access()`. Membership deactivation or role change calls `closeUser`.
- [ ] `src/routes/api/resto/outlets/[outletId]/live.ts`: 426 without `Upgrade`, 403 on foreign `Origin`, 404 when `canListen` is false.
- [ ] Client `src/features/resto/app/live.ts`: socket for the active outlet, backoff reconnect, full invalidation on open, outlet-scoped invalidation on notice, `useLiveConnected()`, "Live" badge, stale/error banner, slow polling fallback paused while the tab is hidden. Remove the short `refetchInterval` from step 6.
- [ ] Tests (`tests/resto-live.test.ts`, modeled on gobiz-bridge `tests/live.test.ts`): 401 without session, 403 foreign Origin, 426 plain request, 404 for another outlet or company, notices reach only sockets of the changed outlet, a deactivated member's socket is closed, a second device's submit/delivery notice arrives, ping answered, no payload data in any message.
- [ ] Measure in a browser (two devices): time from submit to the kitchen screen and from ready to the waiter screen; check `vite dev` and `vite preview` both pass the upgrade through. Record numbers in Log.

### 9. Reports and audit views (AC-13)
- [ ] `reports.ts`: local date range, outlet filter, settled bill count, sales total, payment-method totals (allocations, not tender), paid-void count and amount shown separately, drill-down to authorized bills and receipts.
- [ ] Scope: company admin sees all outlets with a breakdown, supervisor only assigned outlets, other roles no access.
- [ ] Audit list for supervisors (outlet) and company admins (company).
- [ ] UI: report page and audit page.
- [ ] Tests: A + B totals equal the sum of authorized settled bills, open/canceled excluded, cash change excluded, paid voids separate, supervisor A cannot request B or company-wide totals.

### 10. Acceptance
- [ ] `tests/resto-acceptance.test.ts` (or the existing files) covers AC-01 to AC-16; add an AC → test table to this file.
- [ ] Browser walkthrough of cashier → kitchen → waiter → payment → closure on two devices; unauthorized UI and direct API access both rejected.
- [ ] Accessibility pass on cashier, kitchen, and waiter screens: touch targets, labels, keyboard, visible focus, non-color status.
- [ ] README: restaurant section (areas, roles, migrations prefix).
- [ ] Walk the SPEC's Definition of done and record what was and was not verified in Log.

## Log
- 2026-11-12 (step 0): Baseline green on `usecase/resto` (18 test files, 169 tests; `check` and `build` clean). Branch pushed to `origin`.
- 2026-11-12 (step 0): `tests/resto-helpers.ts` has only `member()` (global account via the starter admin API, forced password change done). `setupCompany()` needs the company and membership APIs, so it lands in step 2 with the first test that uses it.
- 2026-11-12 (step 0): Expected merge conflicts with `main` and other `usecase/*` branches: `src/server/migrations.ts` (append-only list; ours are `resto_000N_*`), `src/server/db.ts` (delegation lines, and `fetch()`/`done()` in step 8; gobiz-bridge and catatbareng also add `fetch()`), nav arrays in `src/app.tsx`.
- 2026-11-12 (step 0): `createUser` in `features/auth/server.ts` requires a starter admin token (`administrator()`), so company admins cannot reuse it directly. Step 2 needs a membership-scoped account creation that shares the password hashing and `must_change_password` logic but checks company-admin access instead. Extract the shared part rather than copying it.
- 2026-11-12 (step 1): Schema decisions in `resto_0001_company`: `resto_members(company_id, user_id, is_admin, active)` holds the company-admin flag and the active switch; `resto_outlet_staff` holds one operational role per outlet and has composite foreign keys, so staff can only point at an outlet of their own company and at a member of that company. Outlet codes are 2 to 8 uppercase alphanumerics. `resto_audit` rejects UPDATE and DELETE with triggers.
- 2026-11-12 (step 1): Foreign keys to `users(id)` have no `ON DELETE` action (so RESTRICT) on purpose: history and last-admin rules must not vanish with an account. Consequence: the starter's `deleteUser` throws for any account with restaurant rows. Step 2 must make it return a 409 ("akun masih punya riwayat/keanggotaan restoran") instead of a 500, and test it.
- 2026-11-12 (step 1): `satisfies()` lives in the contract so the client can reuse it for navigation; the server still re-checks everything. A supervisor satisfies cashier needs; anything else is an exact match, except company admin which satisfies all. Step 6 decides per action whether waiter/cashier both count (e.g. delivery) by passing several needs to `authorize()`.
- 2026-11-12 (step 1): Verified: `check`, `test` (20 files, 188 tests), and `build` are green. Mutation check: removing `m.active = 1` from `access()` makes "stops at once when the membership or the account is deactivated" fail; restored afterwards. Tests seed rows with direct SQL (`seed` in `tests/resto-helpers.ts`) because no company API exists yet; replace with `setupCompany()` in step 2. Not verified: nothing is exercised in a browser yet (no UI in this step).
- 2026-11-12 (step 2, server): Split into `company.ts` (create, get, rename), `outlet.ts` (list, create, update name/address), and `members.ts` (list, add, update flags, set or remove outlet role), plus `http.ts` (`reply`, `ids`) for the thin routes. Paths: `POST /api/admin/resto/companies` (starter admin), `/api/resto/companies/:companyId[/outlets[/:outletId]]`, `/members[/:memberId[/outlets/:outletId]]` (PUT `{ role }`, DELETE). Nested `[param]` directories register fine.
- 2026-11-12 (step 2, server): Status codes: out of scope (not a member of the company, or a deactivated membership) is 404; an active member without company-admin rights gets 403 at company level (`authorize()` checks membership for company targets). So supervisors get 403 on every membership and role endpoint, per SPEC ("Supervisors cannot create memberships or grant roles").
- 2026-11-12 (step 2, server): `createUser`'s insert moved into `insertAccount()` in `features/auth/server.ts` (shared with `addMember`); `usernameValue` and `validPassword` are now exported. `deleteUser` catches the foreign-key error and answers 409 instead of 500 (generic: it knows nothing about restaurant tables).
- 2026-11-12 (step 2, server): Credential safety: adding a member either creates a new account (409 when the username exists, so nothing is overwritten) or links an existing active account by username. No endpoint returns or resets a password; `PUT .../members/:id` accepts only `admin` and `active`. Side effect to accept: the 409/404 difference lets a company admin test whether a username exists, as the starter's own admin screen already does.
- 2026-11-12 (step 2, server): Staff audit actions are `staff.assign:<role>`, `staff.change:<role>` (new role) and `staff.remove`; there is no separate detail column. A starter admin deactivating a person's global account can leave a company without an active admin (global account lifecycle stays with starter admins); `access()` already ignores inactive accounts.
- 2026-11-12 (step 2, server): Verified: `check`, `test` (21 files, 208 tests), `build`. Mutation checks: disabling the last-admin guard and disabling the `deleteUser` catch each fail exactly one test. Remaining for step 2: UI (outlet selector in the shell, company admin pages, starter-admin company form).
- 2026-11-12 (step 2, UI): Shell got one optional `header` component slot (`Area.header`), so the active outlet shows in the top bar without the shell knowing about restaurants. `app.tsx` passes `ActiveOutlet`. Pages: `/app/resto` (outlet selector, lists every authorized outlet, picks nothing for the user), `/app/resto/o/:outletId` (outlet landing; "Outlet tidak tersedia" for any id the user may not use, never another outlet), `/app/resto/c/:companyId/outlets` and `/members` (company admin), `/admin/resto` (starter admin creates a company). `FormDialog` is now exported from `features/auth/admin/UserDialogs.tsx` and reused (one-word change in a starter file).
- 2026-11-12 (step 2, UI): Verified in a real browser against `vite dev` (fresh local state, removed afterwards): starter admin creates a company (unknown admin username shows the server error inside the form); the starter admin then sees "belum terdaftar" in the selector, so global admin grants nothing; company admin adds an outlet (lowercase code stored as `MLG1`), sees the active-outlet badge with role, `/app/resto/o/999` shows "Outlet tidak tersedia"; adds a new account with a temporary password and sets its role through the select, after which that account sees only that outlet and gets 403 on the member list; revoking the last company admin shows the 409 message as a toast and changes nothing. Console had only the expected 409. Not verified: mobile/touch layout, keyboard-only walk through the role selects, dark mode, the members page with several outlets and many members.
- 2026-11-12 (step 2): Step 2 is complete. `check`, `test` (21 files, 208 tests), and `build` are green. No UI tests exist (the repo has no browser test setup); UI behavior rests on the manual run above.
- 2026-11-12 (step 3): Files: `setup.ts` (stations, tables, staff list, station assignments), `outlet.ts` (now also `getOutlet`, `updateReceipt`, and timezone/archive in `updateOutlet`), `blockers.ts` (the four "unfinished work" checks, stubs for now). Routes under `/api/resto/outlets/:outletId`: `GET /`, `PUT /receipt`, `GET|POST /stations`, `PUT /stations/:id`, `GET|POST /tables`, `PUT /tables/:id`, `GET /staff`, `PUT /staff/:userId/stations` (`{ stationIds }`, the full set).
- 2026-11-12 (step 3): Who may do what: supervisor of the outlet and company admin manage stations, tables, assignments, and receipt text; cashiers and waiters may read tables; every role of the outlet may read the outlet detail (including receipt text); timezone and archiving are company admin only (they live on the company outlet route). Ids from another outlet or company in a body or URL answer 404, like unknown ids, and write nothing. A non-kitchen target for station assignment answers 409.
- 2026-11-12 (step 3): Audit now has a nullable `detail` column (old to new values such as `Asia/Jakarta → Asia/Makassar`, station and table names). Station assignments are audited per station (`station_assignment`, id `stationId:userId`, `assign` or `unassign`). Changing a staff member away from kitchen, or removing them, clears their assignments and audits each. Step 4 reuses `detail` for menu and price changes.
- 2026-11-12 (step 3): Timezone is validated with `Intl` and stored in its canonical spelling. Unlike archiving, an unchanged timezone is a no-op without audit. Station names and table labels are unique ignoring case (`COLLATE NOCASE`).
- 2026-11-12 (step 3): Gotcha: the starter route `/:screen{login|setup|signup|password}` in `src/index.tsx` also matches nested paths such as `/app/x/setup` and redirects them, so the page is `/app/resto/o/:outletId/config`, not `/setup`. Avoid those four words as the last segment of any page URL. Not fixed in the starter.
- 2026-11-12 (step 3): Verified: `check`, `test` (22 files, 228 tests), `build`. Mutation checks: dropping the foreign-station check, the outlet scope on station update, the assignment clearing on role change, and the supervisor requirement on station create each fail exactly one test. Browser run against `vite dev` (fresh local state, removed afterwards): supervisor adds stations (duplicate name shows the error inside the dialog), adds a table, ticks a station for a kitchen account, archives a station, saves receipt text; company admin changes the timezone (typed lowercase, stored canonical) and archives and restores an outlet through the dialog checkbox. Console had only the expected 409. Not verified: mobile/touch layout, keyboard-only walk, dark mode, the cashier/waiter views of tables (no page yet).
- 2026-11-12 (step 4): Files: `catalog.ts` (categories and modifiers share one factory; products; product-modifier sets), `menu.ts` (menu entries, outlet modifier offers). Routes: `/api/resto/companies/:companyId/{categories,modifiers,products}[/:id]` and `/products/:id/modifiers` (PUT `{ modifiers: [{ modifierId, required, isDefault }] }`, the full set); `/api/resto/outlets/:outletId/menu[/:productId]` (PUT partial `{ price, published, available, stationId, skipKitchen }`) and `/modifiers[/:modifierId]` (PUT `{ price, available }`). Catalog endpoints are company admin only; menu GET is for cashier and up (supervisors satisfy cashier), menu PUT for supervisor and up.
- 2026-11-12 (step 4): Model decisions. A modifier is a flat, shared name; it has no company-wide price, so each outlet prices it (an outlet "offers" a modifier once it has a row; `available` is stock). A product's modifier assignment carries `required` (every order line must include it) and `isDefault` (preselected). There are no modifier groups or choose-one rules (out of SPEC). A menu entry exists per outlet and product; `published` is the explicit publication, `available` is "in stock". The DB enforces `published` implies a station or skip-kitchen, and skip-kitchen implies no station.
- 2026-11-12 (step 4): Edit semantics. The first edit of an entry needs a price (400). Picking a station switches skip-kitchen off and skip-kitchen clears the station; sending both is 400. The product-active and station-active checks run only when publication or routing changes, so a price edit of an already published entry still works. An archived product cannot be newly published but can be unpublished and repriced. Step 5 must refuse to order an archived product, and a product whose required modifier is not offered or available at the outlet (publishing does not check this).
- 2026-11-12 (step 4): A station cannot be archived while published menu entries are routed to it (409); unpublish or reroute first. This is a real check now, separate from the step-6 unfinished-work stub. An unpublished entry may keep pointing at an archived station.
- 2026-11-12 (step 4): Audit actions: `category|modifier|product.create/update/archive/restore`, `product.modifiers`, `menu.price`, `menu.route`, `menu.publish/unpublish`, `menu.available/unavailable`, `menu.modifier_price`, `menu.modifier_available/unavailable`; `detail` holds `Name: old → new`, and only real changes are audited (a repeat of the current values writes nothing).
- 2026-11-12 (step 4): Verified: `check`, `test` (24 files, 251 tests), `build`. Mutation checks, each failing exactly one test: dropping the category company check, the menu station lookup, the company scope of the menu product lookup, the supervisor requirement on menu writes, the publish-needs-station rule, and the station archive guard. Browser run against `vite dev` (fresh local state, removed afterwards): company admin adds a category and a modifier, creates a product with the category chosen in the select, assigns the modifier as required; a supervisor sees the outlet menu, gets the inline 409 when publishing without a station, publishes with a station and price, prices the modifier; the other outlet's menu stays empty; the supervisor opening the company catalog page sees "Tidak berwenang." from the server. Not verified: mobile layout, keyboard-only walk, dark mode, long catalogs, the catalog pages for products with many modifiers.
