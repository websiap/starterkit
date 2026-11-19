# Handoff

The first file a new session reads. It says where the work stands and how to pick it up; it does not repeat the plan. Status of every step: [PLAN.md](./PLAN.md) and the phase files. Requirements: [SPEC.md](./SPEC.md). Project rules: `AGENTS.project.md`.

**Rewrite this file at the end of every session** (and whenever work stops mid-step), in the same commit as the work. Replace it rather than appending: history belongs in PLAN.md's Log and in git.

Last updated: 2026-11-19, end of F0.

## Start here

1. Work in the worktree `/Users/fadlee/Projects/fullstack-hono-react-cf-akuntansi` (branch `usecase/akuntansi`). Changes to the starter go to `/Users/fadlee/Projects/fullstack-hono-react-cf-main` (branch `main`) first.
2. Read `AGENTS.project.md`, this file, then the phase file named under **Next**.
3. Check the tree is clean and green: `git status`, `bun install && bun run check && bun run test`.

## Where the work stands

- **Done:** F0 (foundation). `main` at `9188a65` (pushed: shared UI, and the handoff rule in AGENTS.md) is merged here with `sync-main` (332 tests green).
- **Pushed:** `main` and `usecase/akuntansi` are on origin. On another computer: `git fetch`, then `git worktree add ../fullstack-hono-react-cf-akuntansi usecase/akuntansi` (or check the branch out), `bun install`.
- **Uncommitted or half-done work:** none.

## Next

F1, [phases/F1-general-ledger.md](./phases/F1-general-ledger.md):

1. **S0 on `main`:** sidebar groups (an optional `group` on nav entries) so the project can show Penjualan, Pembelian, Kas & Bank, Akuntansi, Barang, Laporan. Then `check-branches`, ask before pushing, `sync-main` here.
2. **S1:** `ledger_0002_entries` and `posting.ts` (ADR 0002), test-first.

## What exists

- `src/project/config.ts`: combined areas, `notes` disabled, `/app` served by `ledger`.
- `src/features/ledger/`: migration `ledger_0001_books` (currencies, `ledger_books`, `accounts`, `sequences` with `journal` → `JU-`); `money.ts` (`toBase`, `balanceInBase`, `lineAmount`, `parseRate`, tested); `account-types.ts`; `templates.ts` (Jasa, Dagang, 10 system accounts); `contract.ts`; `server.ts` (`booksState`, `setupBooks`); `settings.ts` (`business.*`; the business name is `site.title`); routes `GET /api/ledger/books`, `POST /api/admin/ledger/setup`; pages `app/Home.tsx`, `app/SetupWizard.tsx`.
- Shared UI in `src/ui/` (README lists them): `NumberInput` + `number.ts`, `Combobox`, `DetailDrawer` + `useViewParam`, `FormPage`, `line-editor/LineEditor`, `paste/PasteImport` + `paste/parse.ts`, `CopyTsv`, `ReportTable` + `reportCells`, `PeriodPicker` + `period.ts`, command palette (`commands` and `search` in a plugin's `client.ts`), and the older `PageHeader`, `DataTable`, `RowActions`, `ConfirmDialog`, `FormSheet`, `StatCard`, `BarChart`.

## Good to know

- **Local dev:** `bun run dev`. When another worktree's dev server is running, give a port: `bun run dev -- --port 5191 --strictPort`. A fresh local database asks for the first admin at `/setup`; `/app` then shows the setup wizard.
- **Browser checks:** `chrome-devtools-axi` works; after `emulate --viewport` its screenshots may fail until `stop`/`start`. Typing into a dirty form while Vite reloads triggers a `beforeunload` dialog: `chrome-devtools-axi dialog accept`.
- **check-branches:** "identity FAILED" for `usecase/installer` and `usecase/qris-bridge` is theirs (they edit a docs file of `main`), not ours.
- **Bigcapital** (the UX reference) is cached at `~/.opensrc/repos/github.com/bigcapitalhq/bigcapital/develop`. AGPL: read it, never copy from it.
