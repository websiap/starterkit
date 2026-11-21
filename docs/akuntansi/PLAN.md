# Accounting Plan and Tracking

Spec: [SPEC.md](./SPEC.md). Steps per phase: [phases/](./phases/). Update the phase file and the table below in the same commit as the work they track.

## How to resume

1. Read [HANDOFF.md](./HANDOFF.md) first (where the work stands, what is next), then `AGENTS.project.md`, SPEC.md, and the phase it names.
2. `git log --oneline` shows the last finished step. Commits are prefixed with the plugin (`ledger:`, `sales:`) or `akuntansi:` for cross-cutting work and docs.
3. Run `bun install && bun run check && bun run test && bun run build` before continuing. If one fails on a clean tree, fix that first.
4. Add short notes under **Log** when a decision changes or something surprising happens.
5. At the end of a session, or when work stops mid-step, rewrite HANDOFF.md in the same commit.

## Rules for every step

- Keep `check`, `test`, and `build` green at the end of each step.
- New behaviour is test-first: write the failing test, watch it fail, then implement.
- Before a phase starts, re-read its file and refine it with the user if needed (fields, screens). A later phase file is a draft until then; F0 to F3 are detailed, F4 to F9 are outlines that follow the same patterns.
- Work on `usecase/akuntansi` in the worktree `../fullstack-hono-react-cf-akuntansi`. Shared UI and any new starter hook go to `main` first (worktree `../fullstack-hono-react-cf-main`), with `bun run check-branches` before pushing, then `bun run sync-main` here. Both need the user's go-ahead.
- No remote deploy, secret change, or push without asking the user.
- Migrations are append-only. Never edit a committed migration; add `<plugin>_000N_*`.
- Every posting write runs in one `write(...)` method without `await`; every read-only method is `read(...)`.
- Each phase ends with a manual pass in the browser (`bun run dev`) on desktop and at 360 px, recorded in its Log.
- Code, comments, docs, and commits are in English. UI text and API error messages are in Indonesian.

## Decisions

- **Plugins** (folder = name = RPC prefix = migration prefix): `ledger` (books setup, currencies, accounts, posting, journals, opening balances, lock date, sequences, ledger reports), `contacts`, `items` (items, categories, units, tax rates), `sales`, `purchases`, `banking`, `reports` (financial statements and dashboard), `inventory`, `automation` (recurring documents; the only plugin with `alarm`). Dependencies by `after`: everything after `ledger`; `sales`/`purchases` after `contacts` and `items`; `inventory` after `sales` and `purchases`. If `main` ever adds a plugin with one of these names, rename ours at that sync.
- **Cross-plugin calls** happen in `server.ts` (inside the Durable Object): `sales/server.ts` imports `ledger/posting.ts` and `contacts/server.ts`. Browser code never imports them.
- **Contracts**: hand-written `parseX(value: unknown)` like the starter's `notes/contract.ts`; shared money parsing in `ledger/money.ts` (pure, imported by both client and server).
- **Lists** use the starter's `ListSpec`/`useDataTable` (`src/features/list/contract.ts`, `src/ui/data-table`).
- **Account types** are a fixed list in `ledger/account-types.ts` (key, Indonesian label, root type, normal side, report section, allows currency), modelled on Bigcapital's 19 types. System accounts (receivable, payable, retained earnings, opening balance equity, exchange gain/loss, PPN output, PPN input, inventory, COGS, rounding) are rows with a `system_key` that cannot be deleted or change type.
- **Settings vs tables**: profile and display options (address, NPWP, phone, email; later logo, print footer, number formats) are `settings.ts` entries; the business name is the starter's `site.title`. Anything a rule depends on (base currency, books start date, fiscal year start, time zone, lock date, sequences) is in `ledger` tables, changed through RPC methods.
- **Areas**: `areas: 'combined'` and `replace: { '/app': 'ledger' }` in `src/project/config.ts`; `notes` disabled. The planned sidebar groups (Penjualan, Pembelian, Kas & Bank, Akuntansi, Barang, Laporan) need a `group` field on nav entries, added on `main` in F1.
- **Worker name** `akuntansi`, Durable Object class exported as `AkuntansiDb` (`bun run init-project akuntansi`).

## Phases

| Phase | File | Status | Needs `main` first |
|---|---|---|---|
| F0 Foundation | [F0-foundation.md](./phases/F0-foundation.md) | done | yes: shared UI |
| F1 General ledger | [F1-general-ledger.md](./phases/F1-general-ledger.md) | done | yes: nav groups (done, `1949133`) |
| F2 Master data | [F2-master-data.md](./phases/F2-master-data.md) | done | no |
| F3 Sales | [F3-sales.md](./phases/F3-sales.md) | done (print dialog check by the user pending) | no |
| F4 Purchases | [F4-purchases.md](./phases/F4-purchases.md) | done (print dialog check by the user pending) | no |
| F5 Cash and bank | [F5-cash-bank.md](./phases/F5-cash-bank.md) | done (print preview left to the user) | no |
| F6 Reports | [F6-reports.md](./phases/F6-reports.md) | done (print dialog check by the user pending) | no |
| F7 Inventory | [F7-inventory.md](./phases/F7-inventory.md) | built and reviewed (S0 to S6, the manual pass, the code review); push next | no |
| F8 Multi-currency | [F8-multi-currency.md](./phases/F8-multi-currency.md) | not started | no |
| F9 Extensions | [F9-extensions.md](./phases/F9-extensions.md) | not started | maybe: roles hook in auth |

A usable product for a service business exists after F3; for a trading business after F7. F4 to F6 can be reordered if the user needs one sooner; F7 needs F3 and F4; F8 needs F5.

## Later (not planned yet)

- **Production (manufacturing)**, a phase after F7: bills of materials (recipes) per finished good, production orders that consume raw materials and produce finished goods at average cost, work in progress, direct labour and overhead absorbed into the cost of goods made, and a cost of goods manufactured report. Needs F7's stock movements and average cost; ADR 0004 (cost recomputation) must leave room for production movements (in for finished goods, out for materials, in the same write). Until then the "Manufaktur" chart of accounts template lets a producer keep books with manual journals. Asked by the user on 2026-11-19.
- **Landed costs** (freight, duties allocated to an item's cost by value, quantity, or weight) and **gross profit per item** (a cost column in sales by item): left out of F7 on 2026-11-20. Until then freight is an expense or a `value` stock adjustment. Warehouses and transfers, and FIFO or lot costing, are later too (F7 Decisions, ADR 0004).

## Log

- 2026-11-19: Branch `usecase/akuntansi` and worktree created from `main` at `2a6d64e`. Spec, plan, phase files, and ADRs 0001 to 0003 written; nothing implemented.
- 2026-11-19: F0 Part A (shared UI, command palette hooks) committed on local `main`, `check-branches` run; Part B (project setup, ledger plugin, setup wizard, home) committed here. Push of `main` and `sync-main` wait for the user.
- 2026-11-19: `main` pushed (`c10b2bc`) with the user's approval and synced here (332 tests). F0 done; F1 is next.
- 2026-11-19: Handoff moved to its own file, HANDOFF.md, rewritten at the end of every session.
- 2026-11-19: F1 S0: nav entries take an optional `group` on `main` (`1949133`), `check-branches` green for all 12 projects, pushed with the user's approval, synced here. F1 S1: `ledger_0002_entries`, `posting.ts` (`postEntries`, `unpostEntries`, `posting` transaction wrapper, `LedgerError`), 13 tests (345 total).
- 2026-11-19: F1 S2: accounts RPC and API (`/api/ledger/accounts`, `[id]`, `[id]/active`, `[id]/entries`), `account-tree.ts`, `/app/accounts` (tree by root type, filters, copy, sheet form, drawer with entries), sidebar group Akuntansi, palette "Akun baru" (`?new=1`). 16 tests (361 total); checked in the browser at desktop and 360 px.
- 2026-11-19: F1 S3: accounts paste import (`/api/ledger/account-import/preview|commit`, `AccountImport` with `PasteImport`, "Impor" on `/app/accounts`). New accounts only; parent codes from the chart or the paste in any order; issues per row and field; all or none in one transaction (AC-F1-07). 5 tests (366 total); checked in the browser.
- 2026-11-19: F1 S4: journals (`ledger_0003_journals`: `journals`, `journal_lines`; numbers from `sequences`), `saveJournal`/`deleteJournal` inside `posting(...)`, lock and start-date checks on old and new dates, `/api/ledger/journals`, `/api/ledger/entries`; pages: list (`DataTable`, period), form (`LineEditor`, paste, quick-create account), drawer (lines, Jurnal tab via `SourceEntries`), duplicate, print window; `shift+J`. 8 tests (374 total); checked in the browser.
- 2026-11-19: F1 S5: opening balances: the `kind = 'opening'` journal (number `SALDO-AWAL`), entries with `source_type = 'opening'`, the difference on Ekuitas Saldo Awal (line memo `Selisih saldo awal`), `GET|PUT /api/ledger/opening-balances` with version and lock checks; `/app/opening-balances` with live difference, search, filled-only, paste `code, debit, credit` (client side). Receivable/payable rows wait for F2. 5 tests (379 total); checked in the browser.
- 2026-11-19: F1 S6: lock date: `ledger_0004_lock_history` (`lock_changes`), `GET|PUT /api/admin/ledger/lock-date` (admin by path; earlier or open needs a reason; no future date), `/admin/lock-date` screen with history; date messages now `5 Nov 2026` (`showDate`). 2 tests covering every write path (381 total); checked in the browser.
- 2026-11-19: F1 S7: reports under sidebar group Laporan: Neraca saldo (opening, movements, closing per account, grouped by root, zero toggle; amounts open the general ledger), Buku besar (per account or one, running balance on the normal side, sources link to their pages), Jurnal (entries per source). `/api/ledger/reports/{trial-balance,general-ledger,journal}`; copy and print on each. 6 tests (387 total) incl. AC-F1-02 and AC-F1-06; checked in the browser.
- 2026-11-19: F1 S8: `/admin/books` ("Pembukuan": base currency and start date only while no journal or entry exists, AC-F0-06; fiscal month and time zone any time), `BooksState.inUse`, palette search (`/api/ledger/search`: accounts by code/name, journals by number/reference). 2 tests (389 total). Manual pass done. F1 done; F2 is next.
- 2026-11-19: Chart of accounts template "Manufaktur" (materials, work in progress, finished goods on the system inventory account, production costs); templates may rename a system account by its code. 2 tests (391 total); wizard shows three templates. Production features noted under "Later" as a phase after F7.
- 2026-11-19: `ReportTable` keeps an account code on one line (`main` `fefe3cb`, synced). F2 S1: contacts plugin, RPC, API, 8 tests (399 total); UI is S2.
- 2026-11-19: F2 S2: contacts pages, form, drawer, quick-create, paste import (407 tests). `main` `5d6c9f2` (NumberInput groups thousands while typing) merged here; not pushed.
- 2026-11-19: F2 S3: items, categories, units, item pages and paste import (421 tests).
- 2026-11-19: F2 S4: tax functions in `money.ts`, tax rates API and `/admin/taxes` (432 tests).
- 2026-11-19: F2 S5: R-LEDGER-3, contact opening balances on the form, import, and opening balance screen (439 tests).
- 2026-11-19: F2 S6: shortcuts shift+C, shift+V, shift+T; manual pass with ego-browser at desktop and 360 px. F2 done (439 tests); F3 is next.
- 2026-11-19: F3 refined with the user; F3 S1 (document helpers, numbering) done (464 tests).
- 2026-11-19: F3 S1b done: sequence settings page, `sales` plugin with the discount and write-off accounts page.
- 2026-11-19: F3 S2 done: invoice backend (migration, pure posting, RPC, API; 505 tests).
- 2026-11-19: F3 S3a done: invoice list and drawer (browser-checked).
- 2026-11-19: F3 S3b done: invoice form page (browser-checked).
- 2026-11-19: F3 S3c done: invoice print view, logo and bank details.
- 2026-11-19: F3 S4 done: payments received (allocation, opening balance row, credit, UI; randomized consistency test).
- 2026-11-19: F3 S5a done: estimates with conversion to invoice; shared line and editor code extracted.
- 2026-11-19: F3 S5b done: sales receipts (posted to cash or bank, walk-in customer).
- 2026-11-19: F3 S6 done: credit notes (apply to invoices and the opening balance, refund to cash or bank).
- 2026-11-19: F3 S7 done: write-offs of bad debts (partial, repeatable, removable).
- 2026-11-19: F3 S8 done: public links for invoices and estimates (token, revoke, WhatsApp, copy).
- 2026-11-19: F3 S9 done: AR aging, customer balance summary, customer statement, and `overdue` on the contacts (631 tests).
- 2026-11-19: F3 S10 done: home receivables cards with the overdue list, palette search over the five sales documents (634 tests).
- 2026-11-19: F3 manual pass (desktop and 360 px, in the browser with ego-browser): fixes for narrow screens; the browser's own print dialog is still for the user.
- 2026-11-19: F4 refined with the user (discount account, no payable write-offs, voucher prints); S0 extracts shared document code out of `sales`.
- 2026-11-19: F4 S0 done: the shared document code moved out of `sales` (to `items` and `ledger`); 638 tests.
- 2026-11-19: F4 S1 and S2 done: the `purchases` plugin with its settings and bills (list, drawer, form, print); 664 tests.
- 2026-11-19: F4 S3 done: payments made with allocations, the vendor's opening balance, credit left over, and the cash-out voucher; 677 tests.
- 2026-11-19: F4 S4 done: vendor credits with applying to bills and the opening balance, and refunds; 687 tests.
- 2026-11-19: F4 S5 done: expenses (paid at once, optional payee, paste lines, inclusive or exclusive tax) with a voucher; 701 tests.
- 2026-11-19: F4 S6 done: AP aging, vendor balance summary, vendor statement, and overdue on vendors; 711 tests.
- 2026-11-19: F4 S7 and the manual pass done: payables home cards, palette search over purchase documents, the home's first-steps card rewritten; F4 is done (714 tests).
- 2026-11-19: code reviews of F4 and F3, fixes committed (726 tests). F5 refined with the user (steps S1 to S8).
- 2026-11-20: F5 S1 to S5 done: cash and bank transactions, their pages, statement paste, categorize and exclude, and the bank fee on payments received and made; 773 tests.
- 2026-11-20: F5 S6 done: matching statement lines to ledger sources and creating a payment from a line; 780 tests.
- 2026-11-20: F5 S7 done: bank rules (conditions, order, auto-apply on paste, apply on demand, preview); 798 tests.
- 2026-11-20: F5 S8 done: reconciliation (plan, tick, finish at zero, changed items, undo for the admin); 807 tests.
- 2026-11-20: F5 manual pass done in the browser (desktop and 360 px); the home card now counts new statement lines.
- 2026-11-20: F6 refined with the user (see its Decisions): a `reports` plugin, computed retained earnings, `posted_at` on `ledger_entries`, Home becomes the dashboard; "Transaksi per kontak" and "Rincian akun" dropped.
- 2026-11-20: F6 S1: `reports` plugin with the period and statement helpers and the earnings engine; `posted_at` on `ledger_entries` (`ledger_0006_posted_at`, backfill in `reports_0001_posted_at_backfill`).
- 2026-11-20: F6 S2: profit and loss and balance sheet (comparison, monthly, Ringkas/Rinci, drill-down to the general ledger); Laba Ditahan and Laba Tahun Berjalan computed.
- 2026-11-20: F6 S3: cash flow, indirect method, closing cash checked against the cash and bank balances.
- 2026-11-20: F6 S4: sales and purchases per contact and per item, and the PPN tax summary, all checked against the ledger.
- 2026-11-20: F6 S5: the general ledger filters by several accounts, a contact, and source types.
- 2026-11-20: F6 S6: Home is the dashboard (profit this month, twelve-month chart, due soon, recent activity).
- 2026-11-20: F6 manual pass with ego-browser (desktop, 360 px, print windows, drill-downs). F6 done (874 tests); F7 is next.
- 2026-11-20: F7 refined with the user (grill-me): moving average, one location, negative stock refused, inventory account per item, synchronous bounded recompute, separate cost entries, returns at the average, opening stock per item, `value` adjustments, no landed costs, room for production. ADR 0004 drafted (proposed); S0 measures the recompute limit. F7 steps split into S0 to S6.
- 2026-11-20: F7 reviewed against the code; gaps closed in the phase file and ADR 0004 (inventory accounts posted only by the engine, bill discount share on the inventory account, account lock, `cogs_*` sources, `average` cost basis, purchase return guards, same-day order, adjustment account setting, AC-F7-07 and AC-F7-08).
- 2026-11-20: F7 reviewed a second time against the code; gaps closed in the phase file and ADR 0004 (average at zero stock, `inventory_return_difference`, only changed items replayed and AC-F7-09, account deactivation and type guards, old data on inventory accounts, `discountShares`, opening stock across plugins). Further gaps are settled in the step that meets them.
- 2026-11-20: F7 S0: recompute benchmark in local workerd (10,000 later sales in 0.6 to 0.9 s, 15,000 in about 1 s); `RECOMPUTE_LIMIT = 10_000`; ADR 0004 accepted.
- 2026-11-20: F7 S1: the pure stock engine (`inventory/engine.ts`): order, three cost bases (`derived` not yet), moving average from totals with BigInt, recompute with backdated inserts, edits, deletes, negative quantity and value guards, purchase return difference, average at zero stock, only changed items replayed, `RECOMPUTE_LIMIT`. 32 tests (906 total).
- 2026-11-20: F7 S2: the `inventory` plugin (`inventory_0001_movements`: `stock_movements`, `inventory_accounts`), `movements.ts` (loads rows for the engine, writes its plan), the adjustment account setting (`/admin/inventory`), the inventory kind in items (inventory and cost accounts, reorder point, account lock), inventory accounts posted only for the item they belong to (`postEntries` guard, journals, document lines, bank counter accounts, pickers), accounts of items with stock cannot be deactivated or change type, opening stock per item on the opening balances screen (the opening journal reads it by SQL). 21 tests (927 total).
- 2026-11-20: F7 S3: purchases side. Bills of inventory items bring goods into stock at the line cost (`given`), vendor credits take them out at the credited value; the line's account is locked to the item's inventory account (the server overwrites it), `documentTotals.discountShares` and the document discount's share on the inventory account, the "kembalikan ke stok" checkbox (`purchases_0007_restock`; off credits the item's cost of goods sold), `inventory_return_difference` posted and re-posted from the stored rows. 13 tests (940 total), each checking AC-F7-01 and AC-F7-05 (`inventory/testing.ts`).
- 2026-11-20: F7 S4: sales side. Invoices, receipts, and credit notes move stock at the average cost (`average` basis), with their cost as separate entries (`cogs_invoice`, `cogs_receipt`, `cogs_credit_note`) posted from the stored rows and posted again when a recompute gives a movement a new cost (a backdated bill, an edited bill, changed opening stock); `sales_0009_restock` and the "Ke stok" box on credit notes; negative stock refused with nothing written; `inventoryAvailability` and "Tersedia" on the invoice, receipt, and vendor credit forms. 13 tests (953 total) incl. AC-F7-02, -03, -04, -06.
- 2026-11-20: F7 S5: stock adjustments (`inventory_0002_adjustments`, `adjustments.ts`, API `/api/inventory/adjustments`, pages `/app/stock-adjustments`): quantity adjustments (a decrease at the average cost, an increase at the average or at a given value) and value adjustments (a revaluation of zero quantity); their journal is posted from the stored movements and posted again by a recompute; the adjustment's account cannot be deactivated or change type while adjustments use it. 10 tests (963 total).
- 2026-11-20: F7 S6: reports (`inventory/reports.ts`: `valuation` with the ledger check and the sources of a difference, `stockSummary`, `itemMovements`; API `/api/inventory/reports/{valuation,summary,movements}`; pages Valuasi persediaan, Ringkasan stok, Mutasi barang under Laporan), the item list's on hand, value, and "Stok menipis" filter, the item drawer's Stok tab, the home's low-stock card. Manual pass in the browser (desktop and 360 px) found two things, both fixed: the bill form still said inventory was "coming", and unchecking "Ke stok" put the account back but restored the checkbox (a stale row in an async update). 10 tests (973 total).
- 2026-11-21: F7 code review: four fixes (the recompute limit no longer refuses an edit that changes no stock, `restock` ignored on documents without the column, document editor dirty state, the adjustment account setting guarded) and one open point on the opening screen's two requests (see the phase log).
- 2026-11-21: The opening screen saves balances and stock in one request (`PUT /api/inventory/opening`), so a refusal saves neither.
- 2026-11-21: Demo data (before F8, at the user's request): `bun run seed` fills an empty database, local or remote, with a year of a made-up business through the HTTP API; `--business dagang|jasa|manufaktur`. See HANDOFF.
