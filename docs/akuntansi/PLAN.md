# Accounting Plan and Tracking

Spec: [SPEC.md](./SPEC.md). Steps per phase: [phases/](./phases/). Update the phase file and the table below in the same commit as the work they track.

## How to resume

1. Read `AGENTS.project.md`, SPEC.md, **Current state** below, then the phase marked "in progress" (or "next") and its first unchecked step.
2. `git log --oneline` shows the last finished step. Commits are prefixed with the plugin (`ledger:`, `sales:`) or `akuntansi:` for cross-cutting work and docs.
3. Run `bun install && bun run check && bun run test && bun run build` before continuing. If one fails on a clean tree, fix that first.
4. Add short notes under **Log** when a decision changes or something surprising happens.

## Current state

Updated 2026-11-19, after F0.

- **Done:** F0. `main` at `c10b2bc` (pushed) has the shared UI; `usecase/akuntansi` has merged it (`sync-main`, 332 tests green). `usecase/akuntansi` itself is not pushed yet: ask before pushing.
- **Next:** F1, step S0 (sidebar groups on `main`), then S1 (ledger entries and posting).
- **What exists in this project:** `src/project/config.ts` (combined areas, `notes` off, `/app` served by `ledger`); the `ledger` plugin: `ledger_0001_books` (currencies, `ledger_books`, `accounts`, `sequences`), `money.ts` (+ tests), `account-types.ts`, `templates.ts`, `contract.ts`, `server.ts` (`booksState`, `setupBooks`), `settings.ts` (`business.*`), routes `GET /api/ledger/books` and `POST /api/admin/ledger/setup`, pages `app/Home.tsx` and `app/SetupWizard.tsx`.
- **Shared UI to build on** (all in `src/ui/`, see README): `NumberInput` + `number.ts`, `Combobox`, `DetailDrawer` + `useViewParam`, `FormPage`, `line-editor/LineEditor`, `paste/PasteImport` + `paste/parse.ts`, `CopyTsv`, `ReportTable` + `reportCells`, `PeriodPicker` + `period.ts`, the command palette (`commands` and `search` in a plugin's `client.ts`), plus the older `PageHeader`, `DataTable`, `RowActions`, `ConfirmDialog`, `FormSheet`, `StatCard`, `BarChart`.
- **Local dev:** `bun run dev` in this worktree. When another worktree's dev server runs too, pass a port: `bun run dev -- --port 5191 --strictPort`. A fresh local database asks for the first admin at `/setup`, then `/app` shows the setup wizard.
- **Known:** `bun run check-branches` reports "identity FAILED" for `usecase/installer` and `usecase/qris-bridge`; both edit a docs file of `main` on their own branch (not caused by our changes).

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
| F1 General ledger | [F1-general-ledger.md](./phases/F1-general-ledger.md) | next | yes: nav groups |
| F2 Master data | [F2-master-data.md](./phases/F2-master-data.md) | not started | no |
| F3 Sales | [F3-sales.md](./phases/F3-sales.md) | not started | maybe: public share token helper, email |
| F4 Purchases | [F4-purchases.md](./phases/F4-purchases.md) | not started | no |
| F5 Cash and bank | [F5-cash-bank.md](./phases/F5-cash-bank.md) | not started | no |
| F6 Reports | [F6-reports.md](./phases/F6-reports.md) | not started | no |
| F7 Inventory | [F7-inventory.md](./phases/F7-inventory.md) | not started | no |
| F8 Multi-currency | [F8-multi-currency.md](./phases/F8-multi-currency.md) | not started | no |
| F9 Extensions | [F9-extensions.md](./phases/F9-extensions.md) | not started | maybe: roles hook in auth |

A usable product for a service business exists after F3; for a trading business after F7. F4 to F6 can be reordered if the user needs one sooner; F7 needs F3 and F4; F8 needs F5.

## Log

- 2026-11-19: Branch `usecase/akuntansi` and worktree created from `main` at `2a6d64e`. Spec, plan, phase files, and ADRs 0001 to 0003 written; nothing implemented.
- 2026-11-19: F0 Part A (shared UI, command palette hooks) committed on local `main`, `check-branches` run; Part B (project setup, ledger plugin, setup wizard, home) committed here. Push of `main` and `sync-main` wait for the user.
- 2026-11-19: `main` pushed (`c10b2bc`) with the user's approval and synced here (332 tests). F0 done; F1 is next.
