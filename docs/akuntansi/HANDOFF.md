# Handoff

The first file a new session reads. It says where the work stands and how to pick it up; it does not repeat the plan. Status of every step: [PLAN.md](./PLAN.md) and the phase files. Requirements: [SPEC.md](./SPEC.md). Project rules: `AGENTS.project.md`.

**Rewrite this file at the end of every session** (and whenever work stops mid-step), in the same commit as the work. Replace it rather than appending: history belongs in PLAN.md's Log and in git.

Last updated: 2026-11-19, F1 after S1.

## Start here

1. Work on branch `usecase/akuntansi` (on the first computer: worktree `../fullstack-hono-react-cf-akuntansi`, next to the `main` worktree `../fullstack-hono-react-cf-main`). Changes to the starter go to `main` first.
2. Read `AGENTS.project.md`, this file, then the phase file named under **Next**.
3. Check the tree is clean and green: `git status`, `bun install && bun run check && bun run test`.

## Where the work stands

- **Done:** F0; F1 S0 (nav `group` on `main` at `1949133`, pushed, synced here) and S1 (`ledger_0002_entries`, `posting.ts`). 345 tests green.
- **Pushed:** `main` is on origin at `1949133`. `usecase/akuntansi` commits after the S0 sync are local until pushed (`git status -sb` shows it).
- **Uncommitted or half-done work:** none.

## Next

F1, [phases/F1-general-ledger.md](./phases/F1-general-ledger.md):

1. **S2:** accounts RPC + tests (rules in the phase file), the accounts page (`/app/accounts`, tree by root type), drawer, sheet form. Give the ledger's nav entries their `group` (`Akuntansi`, `Laporan`).
2. **S3:** accounts paste import.

## What exists

- `src/project/config.ts`: combined areas, `notes` disabled, `/app` served by `ledger`.
- `src/features/ledger/`: migrations `ledger_0001_books` (currencies, `ledger_books`, `accounts`, `sequences` with `journal` → `JU-`) and `ledger_0002_entries` (`ledger_entries`, ADR 0002; `UNIQUE (source_type, source_id, line_no)` doubles as the source index); `posting.ts` (`postEntries`, `unpostEntries`, `posting(storage, run)` = one `transactionSync` turning a `LedgerError` into `{ error, field, status }`); `money.ts`; `account-types.ts`; `templates.ts` (Jasa, Dagang, 10 system accounts); `contract.ts` (`isDate`, `FieldError`); `server.ts` (`booksState`, `setupBooks`); `settings.ts`; routes `GET /api/ledger/books`, `POST /api/admin/ledger/setup`; pages `app/Home.tsx`, `app/SetupWizard.tsx`.
- Shared UI in `src/ui/` (README lists them), and nav entries' optional `group` (sidebar heading; `navGroups` in `src/ui/pages.ts`).

## Good to know

- **Posting rules not yet enforced:** receivable/payable lines need a contact (R-LEDGER-3) from F2; an account's own `currency_code` against the source currency in F8.
- **Write methods are not transactions by themselves:** a thrown error after a `sql.exec` leaves that write in place. Wrap anything that posts in `posting(...)`.
- **Local dev:** `bun run dev`. When another worktree's dev server is running, give a port: `bun run dev -- --port 5191 --strictPort`. A fresh local database asks for the first admin at `/setup`; `/app` then shows the setup wizard.
- **Browser checks:** `chrome-devtools-axi` works; after `emulate --viewport` its screenshots may fail until `stop`/`start`. Typing into a dirty form while Vite reloads triggers a `beforeunload` dialog: `chrome-devtools-axi dialog accept`.
- **check-branches:** all 12 projects were green at `1949133`.
- **Bigcapital** (the UX reference) is cached at `~/.opensrc/repos/github.com/bigcapitalhq/bigcapital/develop`. AGPL: read it, never copy from it.
