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
- **Migrations:** `resto_0001_company` (companies, outlets, memberships, outlet staff, audit), `resto_0002_outlet_setup` (stations, station assignments, tables), `resto_0003_catalog_menu`, `resto_0004_bills`, `resto_0005_settlement` (settlements, payments, receipts, operations, bill counters).
- **Concurrency:** preconditions are checked in the same `transactionSync` that applies the change, via `UPDATE ... WHERE id = ? AND status = ? RETURNING`. Zero rows → 409 with the current state. Operation keys live in `resto_operations(outlet_id, key, kind, payload_hash, result)` for new bill, split, and settlement. No `await` between a check and the write that depends on it.
- **Bill numbers and dates:** `OUTLETCODE-YYYYMMDD-NNNN` from `resto_bill_counters(outlet_id, local_date)`, with the date computed via `Intl` in the outlet's timezone. Settlements store `business_date` (outlet-local) so reports and the timezone lock stay consistent.
- **Money:** `parseMoney` and `parseQty` in the contract (safe integers, explicit caps). Totals are computed on the server from item snapshots only.
- **Freshness (AC-14):** react-query `refetchInterval` (about 4 s) on the cashier board, kitchen, and waiter screens only, paused while the tab is hidden, with a visible stale/error banner. Risk: polling raises Durable Object request counts on the Free plan.
- **Company-admin account creation:** reuse the starter's user-creation path (temporary password, `must_change_password`); never reset an existing account's credentials. Confirm the exact function in `features/auth/server.ts` at step 2.

## Steps

### 0. Preparation
- [x] SPEC.md, `spec.html`, and this PLAN.md written and agreed.
- [ ] Baseline `bun install && bun run check && bun run test && bun run build` is green on a clean tree.
- [ ] `tests/resto-helpers.ts` skeleton: `setupCompany()` returning a company, outlets A and B, and one logged-in account per role (admin, supervisor, cashier, waiter, kitchen) built on `bootstrapAdmin` and the member pattern in `tests/authz.test.ts`.
- [ ] Note in Log which starter files will conflict on merges (`src/server/migrations.ts`, `src/server/db.ts`, nav arrays in `src/app.tsx`).

### 1. Foundations (AC-02, AC-03, AC-15)
- [ ] `src/server/migrations.ts`: append `resto_0001_company` (companies, outlets with unique `(company_id, code)` and timezone, company memberships with active flag, outlet staff assignments with one role each, audit events). Foreign keys to `users(id)`; no change to `users.role`.
- [ ] `src/features/resto/contract.ts`: roles, enums, id parser (`/^[1-9]\d{0,15}$/`), `parseMoney`, `parseQty`, shared types.
- [ ] `src/features/resto/scope.ts`: `access()` per Decisions, plus a role-check helper. Reads active membership on every call.
- [ ] `src/features/resto/audit.ts`: `writeAudit(sql, event)` with company, outlet, actor, entity, action, reason; never stores passwords or tokens.
- [ ] `Db` delegation lines and one throwaway-free route (`GET /api/resto/me`: authorized companies and outlets for the current user).
- [ ] Tests (`tests/resto-scope.test.ts`): global admin alone gets no restaurant access, unknown and foreign ids return 404, weak role returns 403, deactivated membership blocks the next request with a still-valid session, existing migrations and data survive (`tests/migrations.test.ts` stays green).

### 2. Company, outlets, memberships (AC-03, AC-04)
- [ ] `company.ts` + `POST /api/admin/resto/companies`: starter admin only, assigns the first company admin; a freshly signed-up account cannot create one even when none exists.
- [ ] Outlet create/edit (company admin); code unique within company; outlet cannot change company.
- [ ] Memberships: create account or assign an existing account, set role per outlet, kitchen role needs stations later (step 3), deactivate. Last active company admin cannot be removed or demoted. Supervisors cannot grant roles or touch other outlets.
- [ ] Audit: company creation, membership, role changes.
- [ ] UI: outlet selector in the `/app` shell and `Workspace` context (active outlet always visible); company admin pages for outlets and members. Indonesian text.
- [ ] Tests: AC-03 (switching companies and outlets, revocation), AC-04 (last admin, rejected changes leave no partial writes), supervisor limits, audit rows exist.

### 3. Outlet setup (AC-04, AC-12 part)
- [ ] Migration `resto_0002_outlet_setup`: kitchen stations (unique name per outlet), kitchen staff station assignments, tables (unique label per outlet, optional area/capacity), active/archived flags.
- [ ] `outlet.ts`: stations, tables, assignments (company admin and the outlet's supervisor), receipt identity, timezone change rejected once the outlet has a bill (enforced again in step 5 when bills exist).
- [ ] Archive rules: cannot archive an outlet, station, or table with unfinished assigned work (add the work check in steps 5 and 6).
- [ ] UI pages for stations, tables, and assignments.
- [ ] Tests: station/table references must belong to the selected outlet, uniqueness scoped per outlet, supervisor of A cannot assign in B, audit for station assignment changes and timezone changes.

### 4. Catalog and outlet menu (AC-01, AC-02, AC-04)
- [ ] Migration `resto_0003_catalog_menu`: categories, products, modifiers, product-modifier assignments (company scope); outlet menu entries (price, availability, station or skip-kitchen, local modifier prices).
- [ ] `catalog.ts` and `menu.ts`: company admin manages catalog; admin/supervisor manages the outlet menu. A menu entry may reference only that company's catalog and that outlet's stations. Publishing needs an active station unless skip-kitchen.
- [ ] Modifier rules: required selection, defaults, additional price; archive instead of delete.
- [ ] Audit menu and price changes.
- [ ] UI: catalog pages (company) and menu pages (outlet).
- [ ] Tests: AC-01 (same product, different prices and stations at A and B, editing A leaves B unchanged), foreign-company and foreign-outlet references rejected without writes, guessed ids return 404.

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
- [ ] UI: kitchen screen, waiter screen, polling with stale/error banner, touch-friendly controls, statuses distinguishable without color.
- [ ] Tests: every row of the state table (allowed and rejected), cashier and kitchen cannot void, wrong-station kitchen rejected, retried transition returns 409 with current state and applies once, second-device refresh test.

### 7. Settlement, closure, receipts (AC-06, AC-08, AC-09, AC-11, AC-12)
- [ ] Migration `resto_0005_settlement`: settlements, payment allocations (append-only, no update or delete path), receipt snapshots, `business_date`.
- [ ] `settlement.ts`: server-computed total; allocations must sum exactly; cash tender and change kept apart from sales; zero-total nonempty bill settles with no allocation; idempotent by operation key; allocations, paid status, receipt, and audit in one `transactionSync`.
- [ ] Closure: settled and every live item delivered; individual close by cashier/supervisor/admin; table release closes all eligible bills together and records the waiter as actor, otherwise changes nothing and explains what remains.
- [ ] Receipt page for browser print and reprint from the stored snapshot only.
- [ ] UI: payment dialog with several methods, receipt/print page, close and release actions.
- [ ] Tests: AC-08 negatives (under, over, negative, fractional, malformed, unauthorized), parallel settlement of one bill through RPC records one sale, rollback leaves no allocations, same key with another payload rejected, edits after settlement fail and a new bill is used, prepaid table stays occupied, reprint equals the original snapshot.

### 8. Reports and audit views (AC-13)
- [ ] `reports.ts`: local date range, outlet filter, settled bill count, sales total, payment-method totals (allocations, not tender), paid-void count and amount shown separately, drill-down to authorized bills and receipts.
- [ ] Scope: company admin sees all outlets with a breakdown, supervisor only assigned outlets, other roles no access.
- [ ] Audit list for supervisors (outlet) and company admins (company).
- [ ] UI: report page and audit page.
- [ ] Tests: A + B totals equal the sum of authorized settled bills, open/canceled excluded, cash change excluded, paid voids separate, supervisor A cannot request B or company-wide totals.

### 9. Acceptance
- [ ] `tests/resto-acceptance.test.ts` (or the existing files) covers AC-01 to AC-16; add an AC → test table to this file.
- [ ] Browser walkthrough of cashier → kitchen → waiter → payment → closure on two devices; unauthorized UI and direct API access both rejected.
- [ ] Accessibility pass on cashier, kitchen, and waiter screens: touch targets, labels, keyboard, visible focus, non-color status.
- [ ] README: restaurant section (areas, roles, migrations prefix).
- [ ] Walk the SPEC's Definition of done and record what was and was not verified in Log.

## Log

