# Handoff

The first file a new session reads. It says where the work stands and how to pick it up; it does not repeat the plan. Status of every step: [PLAN.md](./PLAN.md) and the phase files. Requirements: [SPEC.md](./SPEC.md). Project rules: `AGENTS.project.md`.

**Rewrite this file at the end of every session** (and whenever work stops mid-step), in the same commit as the work. Replace it rather than appending: history belongs in PLAN.md's Log and in git.

Last updated: 2026-11-19, F3 S1 done (document helpers), F2 done.

## Start here

1. Work on branch `usecase/akuntansi` (on the first computer: worktree `../fullstack-hono-react-cf-akuntansi`, next to the `main` worktree `../fullstack-hono-react-cf-main`). Changes to the starter go to `main` first.
2. Read `AGENTS.project.md`, this file, then the phase file named under **Next**.
3. Check the tree is clean and green: `git status`, `bun install && bun run check && bun run test`.

## Where the work stands

- **Done:** F0, F1, and F2 (all steps, manual passes); F2 (contacts plugin with pages and import; items plugin with categories, units, pages, import). F1: S0 (nav `group`, on `main` at `1949133`), S1 (`ledger_0002_entries`, `posting.ts`), S2 (chart of accounts: RPC, API, page, sheet, drawer), S3 (accounts paste import), S4 (journals), S5 (opening balances), S6 (lock date), S7 (reports), S8 (books settings, palette search). After F1: the "Manufaktur" chart of accounts template. 464 tests green.
- **Pushed:** `main` is on origin at `5d6c9f2` (`check-branches` green for all 12 projects; merged here). `usecase/akuntansi` commits are local until pushed (`git status -sb` shows how many).
- **Uncommitted or half-done work:** none.

## Next

F3 Sales, [phases/F3-sales.md](./phases/F3-sales.md), already refined with the user (decisions marked **(decided)**: opening balance as an allocatable row, discount account in `/admin/sales`, write-offs in their own table, public link for estimates and invoices, logo and bank details in the profile, email moved to F9). S1 is done; next is S1b (`/admin/sequences` and `/admin/sales` pages), then S2 (invoices). Open points F2 leaves for F3: documents post receivable lines with `contactId` themselves; `USED` in `contacts/server.ts` and `items/server.ts` must learn the new document tables (a contact or item used by a document cannot be deleted); `SOURCE_NUMBER` in `ledger/server.ts` and `sourceLink` in `ledger/app/ui.tsx` learn each source type; `taxGroups` in `money.ts` is the tax math (rounded once per rate, `prices_include_tax`); the default tax rate (`is_default`) preselects in new documents; contacts' `overdue` needs the due dates; `QuickContactSheet` and `QuickItemSheet` are the pickers' create sheets; `shift+I` is kept for invoices.

- Receivable/payable accounts are still hidden from `account-picker.ts` (`NEEDS_CONTACT`), so manual journals cannot use them: the server now refuses such a line without a contact (R-LEDGER-3). A contact column on journal lines is not built; F3/F4 documents post those lines with `contactId` themselves.
- Production (manufacturing) is noted in PLAN.md under "Later", as a phase after F7; F7's ADR 0004 must leave room for it.
- `SOURCE_NUMBER` in `server.ts` and `sourceLink` in `app/ui.tsx` learn each new source type.

## What exists

- `src/project/config.ts`: combined areas, `notes` disabled, `/app` served by `ledger`.
- `src/features/ledger/`:
  - migrations `ledger_0001_books`, `ledger_0002_entries`; `posting.ts` (`postEntries`, `unpostEntries`, `posting(storage, run)`); `money.ts`; `account-types.ts`; `templates.ts`.
  - `server.ts`: `booksState`, `setupBooks`, and the accounts (`listAccounts`, `getAccount`, `createAccount`, `updateAccount`, `setAccountActive`, `deleteAccount`, `accountEntries`). Refusals are `Refusal` (`contract.ts`: `error`, `field`, `status`, `confirm`); routes answer them with `reply()` from `http.ts`.
  - `documents.ts` (pure, F3 S1): `documentTotals(lines, { inclusive, discountKind, discountValue, adjustment })` gives `amounts`, `nets` (per-line income before tax and before the document discount), `subtotal`, `discountTotal`, `groups`, `netTotal`, `taxTotal`, `total`; the discount is split across tax rates before tax. Also `splitProportional`, `addDays`, `parseDocumentLines`, `parseDocumentBody`. An invoice posts Dr receivable `total`, Dr discount account `discountTotal`, Cr income `nets`, Cr tax per group, adjustment to the rounding account. `numbering.ts`: `nextNumber`, `claimNumber(sql, docType, table, typed, stored)` for any numbered document (journals use it).
  - `account-tree.ts` (pure): `accountSections` (tree by root type, subtotals on the normal side, filter keeps ancestors), `normalBalance`, `descendantIds`.
  - Journals: `listJournals`, `getJournal`, `saveJournal`, `deleteJournal` (throw LedgerError; the RPC wraps them in `posting`), `sourceEntries`, 
  - Opening balances: `openingBalances`, `saveOpeningBalances` (one `kind = 'opening'` journal, source `opening`, the balancing line on `opening_equity` with memo `Selisih saldo awal`).
  - Lock date: `lockState`, `setLockDate` (history in `lock_changes`).
  - Books settings: `updateBooks`, `booksInUse`; palette: `searchLedger`.
  - Reports: `trialBalance`, `generalLedger`, `journalReport` (`SOURCE_NUMBER` resolves a source's number; later plugins extend it).
  - Import: `planAccountsImport` in `server.ts` (preview = read, commit = write in `transactionSync`); `app/AccountImport.tsx`.
  - API: `GET /api/ledger/books`, `POST /api/admin/ledger/setup`, `GET|POST /api/ledger/accounts`, `GET|PUT|DELETE /api/ledger/accounts/:id`, `POST …/:id/active`, `GET …/:id/entries`, `POST /api/ledger/account-import/preview`, `POST /api/ledger/account-import/commit`, `GET|POST /api/ledger/journals`, `GET|PUT|DELETE /api/ledger/journals/:id`, `GET /api/ledger/entries?type=&id=`, `GET|PUT /api/ledger/opening-balances`, `GET|PUT /api/admin/ledger/lock-date`, `GET /api/ledger/reports/{trial-balance,general-ledger,journal}?from=&to=` (`zero=1`, `account=`), `PUT /api/admin/ledger/books`, `GET /api/ledger/search?q=`.
  - Pages (`app/`): `Home`, `SetupWizard`, `Accounts` (`/app/accounts`, `?view=<id>` drawer, `?new=1` form), `AccountSheet`, `AccountDrawer`, `account-actions.tsx`, `JournalList` (`/app/journals`), `JournalPages` + `JournalForm` (`/new`, `?from=<id>` duplicate, `/:id/edit`), `JournalDrawer`, `OpeningBalances` (`/app/opening-balances`), `BooksSettings` (`/admin/books`) and `LockDate` (`/admin/lock-date`), both under Pengelolaan, `TrialBalanceReport`, `GeneralLedgerReport`, `JournalReportPage` (`/app/reports/*`, group Laporan), `report-ui.tsx` (`useReportPeriod`, `ReportToolbar`, `printReport`), `SourceEntries` (Jurnal tab for every document drawer), `account-picker.ts` (postable accounts: active, no children, no receivable/payable until F2), `print.ts` + `journal-print.ts` (print window) (deactivate with confirm, delete), `ui.tsx` (`Field`, `useMoney`, `formatDate`, `sourceLink`); `contract.ts` `showDate` for dates in server messages.
  - `client.ts`: sidebar "Jurnal umum", "Daftar akun", "Saldo awal" under group Akuntansi; palette "Jurnal umum baru" (`shift+J`) and "Akun baru", and palette `search` (accounts, journals).
- `src/features/contacts/` (F2 S1, S2): pages `/app/customers` and `/app/vendors` (`app/ContactList.tsx`, `ContactDrawer`, `ContactSheet`, `QuickContactSheet` for pickers, `ContactImport`, `contact-actions.tsx`), `client.ts` (nav groups Penjualan and Pembelian, palette). Server and API: `contract.ts` (`parseContact`, types, `CONTACT_KINDS`), `server.ts` (`listContacts`, `getContact`, `createContact`, `updateContact`, `setContactActive`, `deleteContact`, `searchContacts`; `USED` lists the tables that make a contact undeletable, F3/F4 extend it), `plugin.ts` (`contacts_0001_contacts`, RPC `contacts*`), API `GET|POST /api/contacts` (`?q=&kind=&status=&sort=&page=`), `GET|PUT|DELETE /api/contacts/:id`, `POST …/:id/active`, `GET /api/contacts/search?q=&kind=`. Also `GET /api/customers|vendors` (list of one kind), `GET /api/contacts/:id/entries`, `POST /api/contacts/import/preview|commit`. No `overdue` yet (needs F3 due dates).
- `src/features/items/` (F2 S3): `contract.ts` (`parseItem`, `parseName`, `parseItemImport`, `findItemKind`, `ITEM_KINDS`), `server.ts` (items, categories, units, `listTaxRates`, import; `USED` lists what makes an item undeletable, F3/F4/F7 extend it), `plugin.ts` (`items_0001_items`, RPC `items*`), Tax rates: `GET /api/tax-rates`, admin writes under `/api/admin/tax-rates`, page `/admin/taxes` (`app/TaxRates.tsx`), RPC `itemsCreateTaxRate` etc.; `money.ts` has `taxExcluded`, `taxIncluded`, `taxGroups` (per-rate rounding) for F3/F4 documents. API `/api/items`, `/api/items/:id`, `/:id/active`, `/search?q=&purpose=sell|buy`, `/import/preview|commit`, `/api/item-categories`, `/api/units`, `/api/tax-rates`. Pages `/app/items` (`ItemList`, `ItemDrawer`, `ItemSheet`, `QuickItemSheet` for pickers, `ItemImport`), `/app/items/categories` and `/units` (`NamedList`), `item-lookups.ts` (accounts, taxes, categories, units for forms, default sell and cost accounts), `client.ts` (group Barang, palette).
- Shared UI in `src/ui/` (README lists them).

## Good to know

- **Receivable/payable:** they are on the opening balance screen per contact, never as plain account rows, and not in the journal picker.
- **Posting rules not yet enforced:** an account's own `currency_code` against the source currency (F8).
- **Write methods are not transactions by themselves:** a thrown error after a `sql.exec` leaves that write in place. Wrap anything that posts in `posting(...)`.
- **Local test logins:** the scratch databases used for browser checks have the admin `pemilik` / `uji-coba-lokal-123` (scratch folders are lost on reboot; any new one: `POST /api/auth/register`).
- **Local dev:** `bun run dev`. When another worktree's dev server is running, give a port: `bun run dev -- --port 5191 --strictPort`. The worktree's own local database already has an admin from F0 whose password is not recorded. For a throwaway database, run Vite with a config outside the repo that imports the plugins by absolute path and sets `cloudflare({ persistState: { path: '<scratch>/state' } })`, started with `bunx vite --configLoader native --config <file>.mts`; then `POST /api/auth/register` and `POST /api/admin/ledger/setup` from the page.
- **LineEditor paste:** a paste of one cell goes into the input as usual; only several cells or lines reach `onPasteRows`. To test it from `eval`, dispatch a `ClipboardEvent('paste')` with a `DataTransfer` on a cell's button or input (`[data-cell="row:col"]`).
- **zsh:** never name a shell variable `path` (it is tied to `PATH`).
- **Scratch dev database:** a config outside the repo needs absolute imports of `@cloudflare/vite-plugin/dist/index.mjs`, `vite/dist/node/index.js`, `vite-ssr-components/dist/plugin/index.js`, `@tailwindcss/vite/dist/index.mjs`, plus `define: buildDefine()` from `scripts/lib/build-info.ts`, `root`, the `@` alias, and `cloudflare({ persistState })`.
- **ego-browser works too** (`ego-browser skill` prints its guide; ask the user before using the skill): `page.keyboard.insertText` into a paste dialog's textarea, `page.fill`/`click` by `css=#id`, `page.cdp("Emulation.setDeviceMetricsOverride", ...)` for 360 px (the override ends with the script), `page.evaluate` for DOM reads. `click` may fail with "not visible in the viewport" inside a sheet: `scrollIntoView` first.
- **Browser checks:** `chrome-devtools-axi` works; `fill` on two fields in a row often drops the second (use `fillform` or one fill per snapshot), and the first click on a sheet's submit sometimes does nothing. After `emulate --viewport` screenshots fail until `stop`/`start` (which loses cookies; log in again with `fetch('/api/auth/login')`, then `resize 360 780`). `fill` on `PasteImport`'s textarea sets the text but not React's state: in `eval`, set `t.value = 'x'`, then the prototype `value` setter with the text, then dispatch `input`. A `beforeunload` dialog during Vite reloads: `chrome-devtools-axi dialog accept`.
- **check-branches:** all 12 projects were green at `5d6c9f2`.
- **Bigcapital** (the UX reference) is cached at `~/.opensrc/repos/github.com/bigcapitalhq/bigcapital/develop`. AGPL: read it, never copy from it.
