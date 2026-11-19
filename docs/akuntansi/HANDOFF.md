# Handoff

The first file a new session reads. It says where the work stands and how to pick it up; it does not repeat the plan. Status of every step: [PLAN.md](./PLAN.md) and the phase files. Requirements: [SPEC.md](./SPEC.md). Project rules: `AGENTS.project.md`.

**Rewrite this file at the end of every session** (and whenever work stops mid-step), in the same commit as the work. Replace it rather than appending: history belongs in PLAN.md's Log and in git.

Last updated: 2026-11-19, F1 after S6.

## Start here

1. Work on branch `usecase/akuntansi` (on the first computer: worktree `../fullstack-hono-react-cf-akuntansi`, next to the `main` worktree `../fullstack-hono-react-cf-main`). Changes to the starter go to `main` first.
2. Read `AGENTS.project.md`, this file, then the phase file named under **Next**.
3. Check the tree is clean and green: `git status`, `bun install && bun run check && bun run test`.

## Where the work stands

- **Done:** F0; F1 S0 (nav `group`, on `main` at `1949133`), S1 (`ledger_0002_entries`, `posting.ts`), S2 (chart of accounts: RPC, API, page, sheet, drawer), S3 (accounts paste import), S4 (journals), S5 (opening balances), S6 (lock date). 381 tests green.
- **Pushed:** `main` is on origin at `1949133`. `usecase/akuntansi` commits since the S0 sync are local until pushed (`git status -sb` shows how many).
- **Uncommitted or half-done work:** none.

## Next

F1, [phases/F1-general-ledger.md](./phases/F1-general-ledger.md):

1. **S7:** reports under a new sidebar group `Laporan`: Jurnal (entries by source, period), Buku besar (per account: opening balance, entries, running balance, closing), Neraca saldo (debit/credit per account at a date, totals equal). Every amount drills down: trial balance → general ledger for that account and period → source drawer (`sourceLink`). Use `ReportTable`, `PeriodPicker`, `CopyTsv`. Tests: totals equal; AC-F1-06 (GL closing = TB balance); AC-F1-02 (TB before/after an edit differs by the change).
2. **S8:** base currency refused once entries exist (AC-F0-06), `ledgerSearch` for the palette (accounts by code/name, journals by number).

## What exists

- `src/project/config.ts`: combined areas, `notes` disabled, `/app` served by `ledger`.
- `src/features/ledger/`:
  - migrations `ledger_0001_books`, `ledger_0002_entries`; `posting.ts` (`postEntries`, `unpostEntries`, `posting(storage, run)`); `money.ts`; `account-types.ts`; `templates.ts`.
  - `server.ts`: `booksState`, `setupBooks`, and the accounts (`listAccounts`, `getAccount`, `createAccount`, `updateAccount`, `setAccountActive`, `deleteAccount`, `accountEntries`). Refusals are `Refusal` (`contract.ts`: `error`, `field`, `status`, `confirm`); routes answer them with `reply()` from `http.ts`.
  - `account-tree.ts` (pure): `accountSections` (tree by root type, subtotals on the normal side, filter keeps ancestors), `normalBalance`, `descendantIds`.
  - Journals: `listJournals`, `getJournal`, `saveJournal`, `deleteJournal` (throw LedgerError; the RPC wraps them in `posting`), `sourceEntries`, `nextNumber(sql, docType, table)` for any numbered document.
  - Opening balances: `openingBalances`, `saveOpeningBalances` (one `kind = 'opening'` journal, source `opening`, the balancing line on `opening_equity` with memo `Selisih saldo awal`).
  - Lock date: `lockState`, `setLockDate` (history in `lock_changes`).
  - Import: `planAccountsImport` in `server.ts` (preview = read, commit = write in `transactionSync`); `app/AccountImport.tsx`.
  - API: `GET /api/ledger/books`, `POST /api/admin/ledger/setup`, `GET|POST /api/ledger/accounts`, `GET|PUT|DELETE /api/ledger/accounts/:id`, `POST …/:id/active`, `GET …/:id/entries`, `POST /api/ledger/account-import/preview`, `POST /api/ledger/account-import/commit`, `GET|POST /api/ledger/journals`, `GET|PUT|DELETE /api/ledger/journals/:id`, `GET /api/ledger/entries?type=&id=`, `GET|PUT /api/ledger/opening-balances`, `GET|PUT /api/admin/ledger/lock-date`.
  - Pages (`app/`): `Home`, `SetupWizard`, `Accounts` (`/app/accounts`, `?view=<id>` drawer, `?new=1` form), `AccountSheet`, `AccountDrawer`, `account-actions.tsx`, `JournalList` (`/app/journals`), `JournalPages` + `JournalForm` (`/new`, `?from=<id>` duplicate, `/:id/edit`), `JournalDrawer`, `OpeningBalances` (`/app/opening-balances`), `LockDate` (`/admin/lock-date`, under Pengelolaan), `SourceEntries` (Jurnal tab for every document drawer), `account-picker.ts` (postable accounts: active, no children, no receivable/payable until F2), `print.ts` + `journal-print.ts` (print window) (deactivate with confirm, delete), `ui.tsx` (`Field`, `useMoney`, `formatDate`, `sourceLink`); `contract.ts` `showDate` for dates in server messages.
  - `client.ts`: sidebar "Jurnal umum", "Daftar akun", "Saldo awal" under group Akuntansi; palette "Jurnal umum baru" (`shift+J`) and "Akun baru".
- Shared UI in `src/ui/` (README lists them).

## Good to know

- **Waiting for F2 (contacts):** receivable/payable accounts are left out of the journal picker and the opening balance screen.
- **Posting rules not yet enforced:** receivable/payable lines need a contact (R-LEDGER-3) from F2; an account's own `currency_code` against the source currency in F8.
- **Write methods are not transactions by themselves:** a thrown error after a `sql.exec` leaves that write in place. Wrap anything that posts in `posting(...)`.
- **Local dev:** `bun run dev`. When another worktree's dev server is running, give a port: `bun run dev -- --port 5191 --strictPort`. The worktree's own local database already has an admin from F0 whose password is not recorded. For a throwaway database, run Vite with a config outside the repo that imports the plugins by absolute path and sets `cloudflare({ persistState: { path: '<scratch>/state' } })`, started with `bunx vite --configLoader native --config <file>.mts`; then `POST /api/auth/register` and `POST /api/admin/ledger/setup` from the page.
- **LineEditor paste:** a paste of one cell goes into the input as usual; only several cells or lines reach `onPasteRows`. To test it from `eval`, dispatch a `ClipboardEvent('paste')` with a `DataTransfer` on a cell's button or input (`[data-cell="row:col"]`).
- **Browser checks:** `chrome-devtools-axi` works; `fill` on two fields in a row often drops the second (use `fillform` or one fill per snapshot), and the first click on a sheet's submit sometimes does nothing. After `emulate --viewport` screenshots fail until `stop`/`start` (which loses cookies; log in again with `fetch('/api/auth/login')`, then `resize 360 780`). `fill` on `PasteImport`'s textarea sets the text but not React's state: in `eval`, set `t.value = 'x'`, then the prototype `value` setter with the text, then dispatch `input`. A `beforeunload` dialog during Vite reloads: `chrome-devtools-axi dialog accept`.
- **check-branches:** all 12 projects were green at `1949133`.
- **Bigcapital** (the UX reference) is cached at `~/.opensrc/repos/github.com/bigcapitalhq/bigcapital/develop`. AGPL: read it, never copy from it.
