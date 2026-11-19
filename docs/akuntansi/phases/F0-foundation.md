# F0 Foundation

Goal: a project branch with its identity, the shared UI every later phase needs (built on `main`), and a setup wizard that creates the books. At the end, a new deployment asks for the business details once and shows an empty accounting app with its sidebar.

Status: done 2026-11-19. Part A pushed to `main` (c10b2bc) and synced here; logo moved to F3.

## Part A: shared UI on `main`

Built in the `main` worktree, one commit per component, each with a demo in the starter's own pages where one fits (notes) and tests for pure logic. Generic only: no accounting terms. After all of them: `bun run check-branches`, ask before pushing, then `bun run sync-main` on `usecase/akuntansi`.

| Component | Path on `main` | What it does |
|---|---|---|
| Number format and parse | `src/ui/number.ts` | `formatNumber(value, { decimals, scale })` and `parseNumber(text, { decimals })` in Indonesian format (`.` thousands, `,` decimals), integers in, integers out. Accepts `1.234.567`, `1234567`, `1.234,5`; returns an error for ambiguous text (`1,234.5`). Unit-tested. |
| Number inputs | `src/ui/NumberInput.tsx` | Text input that shows formatted text and holds an integer (scaled). Props: `decimals`, `prefix` (`Rp`), `suffix` (`%`), `min`, `max`. Right-aligned, selects all on focus, formats on blur. |
| Combobox | `src/ui/Combobox.tsx` | Async search picker (debounced), keyboard navigation, optional groups and a right-side hint (code, balance), "+ Buat baru «text»" option that calls `onCreate(text)` and selects what it returns. Works in forms and inside the line editor. |
| Detail drawer | `src/ui/DetailDrawer.tsx` | Right-side sheet (full screen below `md`) bound to a URL search param (`?view=<id>`): title, status badge, action bar, tabs, scrolling body, loading and error states. Closing removes the param. Prev/next through the list it was opened from (optional). |
| Form page | `src/ui/FormPage.tsx` | Full-page form layout: header, body, footer, sticky action bar with a primary split button (`Simpan`, `Simpan & baru`, ...). `useUnsavedChanges(dirty)` blocks navigation and tab close with a confirm. |
| Line editor | `src/ui/line-editor/` | Grid of editable rows from column definitions (`{ id, header, width, align, cell: (row, update) => ReactNode }`). Tab/Shift+Tab across cells, Enter goes down and adds a row at the end, Ctrl/Cmd+Backspace removes, drag handle to reorder, a minimum number of empty rows, footer slot for totals. Pasting multi-row text into any cell calls `onPasteRows(rows, startRow, startColumn)`. Below `md` each row is a card. |
| Paste parsing | `src/ui/paste/parse.ts` | ADR 0003 parser: tab-separated with quotes; CSV fallback; returns `string[][]`. `toTsv(rows)` for the reverse. Unit-tested with real clipboard samples from Excel and Google Sheets (cells with newlines, quotes, empty trailing cells). |
| Paste import | `src/ui/paste/PasteImport.tsx` | Wizard in a wide sheet: paste → map (field list with `required`, `aliases`, auto-guess) → preview (table with per-cell errors from a `preview(rows, mapping)` callback, exclude rows) → commit (`commit(rows, mapping)`), result summary. |
| Copy button | `src/ui/CopyTsv.tsx` | "Salin" button that copies `toTsv(rows)` and shows a toast. Used by lists and reports. |
| Report table | `src/ui/ReportTable.tsx` | Read-only table for statements: rows with `depth`, `kind` (`group`, `row`, `subtotal`, `total`), several amount columns (comparison), collapsible groups, sticky header and first column, clickable cells (`onCellClick(row, column)`), negative numbers in parentheses (option), print-friendly CSS. |
| Period picker | `src/ui/PeriodPicker.tsx` | Date range with presets (today, this/last month, this/last quarter, this/last year, custom), with an optional fiscal-year start month that shifts the year presets. Dates are `YYYY-MM-DD`. |
| Command palette and shortcuts | `src/ui/command/` and a client hook | ⌘K/Ctrl+K palette and a shortcut registry with a help sheet (`?`). **Starter change**: `client.ts` gains `commands` (static entries: label, keywords, shortcut, href or action) and `search(query)` (async results grouped by plugin). The palette lists the sidebar pages by default, so existing projects get it for free. Needs `docs/plugins/SPEC.md` and README updates and a test that plugins without the hooks still load. |
| "New" menu | via the existing `header` slot | No starter change: the project's `client.ts` puts a "Buat baru" dropdown in the top bar. Listed here only so it is not built twice. |

## Part B: the project

1. `bun run init-project akuntansi` (Worker name, `AkuntansiDb` alias, `wrangler.jsonc` names). `bun run init-project --check` passes.
2. `src/project/config.ts`: app name "Akuntansi", `areas: 'combined'`, `notes` disabled, sidebar groups (Beranda, Penjualan, Pembelian, Kas & Bank, Akuntansi, Barang, Laporan, Pengaturan); empty groups are hidden until their phase.
3. Business profile settings (`src/features/ledger/settings.ts`): name, address, phone, email, NPWP, timezone (default `Asia/Jakarta`), fiscal year start month (default 1), print footer, bank details for payment, logo (small image stored through an `upload` route, max 200 KB, served from the database).
4. `ledger` plugin skeleton and migration `ledger_0001_books`:
   - `ledger_books(id = 1, base_currency, books_start_date, lock_date, lock_changed_by, lock_changed_at, setup_done_at)`;
   - `currencies(code, name, symbol, precision, active)` seeded with ISO 4217 data for IDR, USD, SGD, MYR, EUR, JPY, CNY, AUD, GBP, SAR (IDR active);
   - `accounts(id, code UNIQUE, name, type, parent_id, currency_code, description, active, system_key UNIQUE, created_at, updated_at, version)`;
   - `sequences(doc_type, prefix, next_number, padding)`.
5. `ledger/money.ts` (pure, client and server): parse and format per currency precision, `convert(fx, rate, from, to)`, `allocateRounding(entries)`, line and tax totals (R-MONEY-3). Unit tests including the rounding cases of ADR 0001.
6. `ledger/account-types.ts`: the fixed type list and its Indonesian labels.
7. Setup wizard (first visit while `setup_done_at` is null, admin only; members see "Pembukuan belum disiapkan, hubungi admin"):
   1. Usaha: name, NPWP (optional), address, timezone.
   2. Mata uang dasar: picker (default IDR), with the warning that it cannot be changed after the first transaction.
   3. Periode: fiscal year start month, books start date (default: first day of the current month).
   4. Daftar akun: template "Jasa", "Dagang", or "Manufaktur" (the account lists below), with a preview; system accounts are always created.
   5. Ringkasan → "Mulai". One write (`ledgerSetup`) creates everything or nothing.
8. Empty home (`/app`): greeting, the business name, and "start here" cards (record opening balances, add customers, create the first invoice) that later phases fill in.

### Chart of accounts templates

System accounts (`system_key` in brackets), every template:

| Code | Name | Type |
|---|---|---|
| 1-10100 | Piutang Usaha [receivable] | accounts-receivable |
| 1-10300 | PPN Masukan [vat_in] | other-current-asset |
| 1-10500 | Persediaan Barang [inventory] | inventory |
| 2-10100 | Hutang Usaha [payable] | accounts-payable |
| 2-10200 | PPN Keluaran [vat_out] | tax-payable |
| 3-20000 | Laba Ditahan [retained_earnings] | equity |
| 3-30000 | Ekuitas Saldo Awal [opening_equity] | equity |
| 5-10000 | Harga Pokok Penjualan [cogs] | cost-of-goods-sold |
| 7-10000 | Laba/Rugi Selisih Kurs [fx_gain_loss] | other-expense |
| 7-10100 | Selisih Pembulatan [rounding] | other-expense |

"Jasa" adds: 1-10001 Kas, 1-10002 Bank, 1-10400 Biaya Dibayar di Muka, 1-20000 Peralatan, 1-20100 Akumulasi Penyusutan Peralatan, 2-10300 Pendapatan Diterima di Muka, 2-10400 Hutang Lain-lain, 3-10000 Modal Pemilik, 3-10100 Prive, 4-10000 Pendapatan Jasa, 4-10200 Diskon Penjualan, 4-20000 Pendapatan Lain-lain, 6-10000 Beban Gaji, 6-10100 Beban Sewa, 6-10200 Beban Listrik dan Air, 6-10300 Beban Telepon dan Internet, 6-10400 Beban Transportasi, 6-10500 Beban Perlengkapan, 6-10600 Beban Pemasaran, 6-10700 Beban Administrasi Bank, 6-10800 Beban Penyusutan, 6-10900 Beban Piutang Tak Tertagih, 7-10200 Beban Lain-lain.

"Dagang" adds the same plus: 4-10100 Penjualan Barang, 5-10100 Diskon Pembelian, 5-10200 Penyesuaian Persediaan, 6-11000 Beban Pengiriman.

"Manufaktur" (added 2026-11-19, after F1) adds all of "Dagang" plus: 1-10510 Persediaan Bahan Baku, 1-10520 Persediaan Bahan Penolong, 1-10530 Persediaan Barang Dalam Proses, 1-20200 Mesin dan Peralatan Produksi, 1-20300 Akumulasi Penyusutan Mesin, 5-20000 Biaya Bahan Baku, 5-20100 Biaya Tenaga Kerja Langsung, 5-20200 Biaya Overhead Pabrik, 5-20300 Beban Penyusutan Mesin Produksi, 5-20400 Beban Pemeliharaan Mesin; and names the system account 1-10500 "Persediaan Barang Jadi" (a template account with a system account's code only renames it). Production itself is recorded with manual journals until the production phase (PLAN.md).

## Steps

### Part A (`main`)
- [x] `number.ts` + `NumberInput`
- [x] `Combobox`
- [x] `DetailDrawer`
- [x] `FormPage` + `useUnsavedChanges`
- [x] line editor
- [x] paste parser + `CopyTsv`
- [x] `PasteImport`
- [x] `ReportTable`
- [x] `PeriodPicker`
- [x] command palette, shortcuts, `commands`/`search` client hooks (+ SPEC and README)
- [x] `check-branches` green (done: every branch merges, typechecks, and tests; installer and qris-bridge fail the identity check for their own older edits of main's docs); pushed with the user's approval; `sync-main` green (332 tests)

### Part B (`usecase/akuntansi`)
- [x] B1 init-project and project config
- [x] B2 business profile settings (logo moved to F3, with printing)
- [x] B3 `ledger_0001_books`, `money.ts`, `account-types.ts`
- [x] B4 setup wizard (`ledgerSetup`, `ledgerBooks`)
- [x] B5 empty home
- [x] Manual pass in the browser: shared UI on a demo page (removed before commit), desktop and 360 px; the wizard on desktop

## Acceptance criteria

- AC-F0-01 `parseNumber` and `formatNumber` round-trip every integer for decimals 0 to 3; ambiguous text is an error, not a guess.
- AC-F0-02 Pasting a block copied from Excel and from Google Sheets (with a cell containing a newline and one containing a quote) yields the same rows.
- AC-F0-03 Plugins without `commands`/`search` still build and the palette lists sidebar pages; every usecase branch passes `check-branches`.
- AC-F0-04 Before setup, every accounting API answers 409 "Pembukuan belum disiapkan"; the wizard is admin-only.
- AC-F0-05 `ledgerSetup` creates the books row, the chosen template's accounts, every system account, and the default sequences in one write; a second call is refused; a failure (invalid date) leaves nothing.
- AC-F0-06 The base currency can be chosen at setup and changed afterwards only while `ledger_entries` is empty (tested in F1 when the table exists).
- AC-F0-07 `money.ts`: conversion and rounding cases from ADR 0001 (IDR base with USD and JPY sources; three-way split that would be off by one) all balance.

## Log
- 2026-11-19: `useUnsaved` blocked a drawer opening (`?view=`) on a dirty form: it now only guards a change of path (commit on main).
- 2026-11-19: Time zone and fiscal year start month moved from settings to `ledger_books` (rules depend on them). The business name is the starter's `site.title`; the profile section is `business.*` (address, phone, email, NPWP).
- 2026-11-19: `ledger/server.ts` has a copy of `todayIn` until `main` is synced; replace it with `@/ui/period` then.
- 2026-11-19: The starter's sidebar has fixed groups (Menu, Pengelolaan). The planned groups (Penjualan, Pembelian, ...) need a `group` field on nav entries on `main`; do it in F1 when the first entries exist.
- 2026-11-19: `PasteImport` sends mapped records (field → cell text) to `preview`/`commit`, not rows plus a mapping; ADR 0003 updated.
- 2026-11-19: `main` pushed and synced; `ledger/server.ts` now uses `todayIn` from `@/ui/period`.
