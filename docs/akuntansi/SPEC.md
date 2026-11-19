# Accounting Spec

Status: agreed 2026-11-19 on `usecase/akuntansi`. Nothing implemented yet. Plan and tracking: [PLAN.md](./PLAN.md); each phase has its own file in [phases/](./phases/). Decisions with their reasons: [decisions/](./decisions/).

Double-entry accounting for one Indonesian small business, on this Hono/React/Cloudflare starter. The feature scope and the UX follow Bigcapital (see `AGENTS.project.md`, "Reference product"); the UI uses the starter's components. This document holds requirements and acceptance criteria. How and in which order they are built is in PLAN.md and the phase files.

## Goals

- Complete books: chart of accounts, journals, sales, purchases, cash and bank, inventory, and the standard reports, correct by construction (every posting balances, every report reconciles with the trial balance).
- UX on par with Bigcapital: fast lists, a detail drawer for every document, full-page forms with a keyboard-friendly line editor, quick-create from any picker, global search and shortcuts, reports with drill-down to the source document.
- Built in phases. Each phase leaves a usable application with its own tests.
- Ready for several currencies from the first migration, even though only the base currency is used until phase F8.
- Works on a phone (lists, drawers, forms, reports), not only on a desktop.

## Non-goals

- Several businesses in one deployment (multi-tenancy), per-tenant databases, SaaS billing.
- File upload for imports (everything is pasted text). A logo for printed documents is the only uploaded file.
- Bank feeds (Plaid and the like), card payments through Stripe, ClickHouse or other analytics stores.
- Indonesian e-Faktur / Coretax integration, payroll, fixed-asset depreciation schedules, budgets, projects and time tracking, branches, multiple warehouses, landed cost, FIFO costing, cash-basis reports. They may be added later as new phases; nothing here may block them.
- Offline mode.

## Users and access

- The starter's accounts: `admin` and `member`. Until phase F9 every signed-in account can read and write the books. Admins also manage accounts, settings, and backups (starter features).
- `areas: 'combined'`: `/app` and `/admin` read as one application for the business owner.
- F9 adds roles inside the books (viewer, staff, accountant) with a permission matrix; see F9.
- Ownership: the books are shared. Unknown ids answer 404. API error messages and UI text are Indonesian.

## Cross-cutting requirements

### Money and currencies (ADR 0001)

- R-MONEY-1: Amounts are integers in the minor unit of their currency. `currencies.precision` gives the number of decimals (IDR 0, USD 2, JPY 0, KWD 3). Amounts stay within `Number.MAX_SAFE_INTEGER`.
- R-MONEY-2: Quantities are integers in thousandths (`1.5` pcs is `1500`). Percentages (discounts, tax rates) are integers in hundredths of a percent (11% is `1100`).
- R-MONEY-3: Line amount = `round(qty × unit_price / 1000)`, then line discount, rounded half away from zero at each step. Document totals are sums of rounded lines. Tax is computed per tax rate on the sum of the lines that carry it, not per line (matches how a faktur pajak shows DPP and PPN).
- R-MONEY-4: Every source (document or journal) has `currency_code` and `exchange_rate` (TEXT decimal, `'1'` for the base currency). Every ledger entry stores `debit`/`credit` in the base currency and `fx_debit`/`fx_credit` in the source currency.
- R-MONEY-5: Conversion to base is computed per entry; a rounding difference after conversion is put on the entry with the largest amount, so the base totals still balance. Only F8 exercises this path, but posting implements and tests it from F1.
- R-MONEY-6: The base currency is chosen at setup. It cannot change once any entry exists.
- R-MONEY-7: Until F8, the currency field on documents is visible but fixed to the base currency; cash and bank accounts can only be in the base currency.
- R-MONEY-8: Money is shown in Indonesian format (`Rp 1.234.567`, `US$ 1.234,56`); inputs accept `1.234.567`, `1234567`, and `1.234,5` and reject ambiguous input with a message.

### Ledger and posting (ADR 0002)

- R-LEDGER-1: `ledger_entries` is the only place balances come from. Account and contact balances are computed with indexed sums, never stored.
- R-LEDGER-2: A source's entries are written by posting and replaced as a whole by re-posting. Base debits equal base credits for each source, or the write fails with nothing changed.
- R-LEDGER-3: Entries reference only active, non-header accounts. Entries on receivable and payable accounts carry a contact. Entries for inventory items carry the item and quantity.
- R-LEDGER-4: Documents in `draft` have no entries. Saving as posted, editing a posted document, or deleting it posts, re-posts, or removes the entries in the same write.
- R-LEDGER-5: Lock date: nothing dated on or before it can be created, edited (old or new date), or deleted. Changing the lock date is an admin action, recorded with who and when.
- R-LEDGER-6: A posted document can be edited (Bigcapital behaviour) unless it is locked or the change breaks a dependent (an invoice total below what was already paid or credited, an item whose stock would go negative). Deleting follows the same rule; a document with applied payments must have them removed first.
- R-LEDGER-7: Every document has a `version`; an update with a stale version is refused (409) and the form tells the user to reload.

### Numbering

- R-NUM-1: Each document type has a sequence (prefix, next number, zero padding), for example `INV-00001`. Numbers are assigned on save inside the write. A user may type a number instead; it must be unique per type.
- R-NUM-2: Sequences are set in Settings (admin), per document type.

### Dates and periods

- R-DATE-1: Dates are `YYYY-MM-DD` in the business timezone (setting, default `Asia/Jakarta`). "Today" is computed in that timezone on the server.
- R-DATE-2: Fiscal year start month is a setting (default January). Reports offer presets: this month, last month, this quarter, this fiscal year, last fiscal year, custom.
- R-DATE-3: Books start date: opening balances are dated on it; nothing can be dated before it.

### Import by pasting (ADR 0003)

- R-IMPORT-1: Every import is: paste text copied from Excel or Google Sheets → the first row becomes the header → map columns to fields (guessed from header names, Indonesian and English) → preview with per-row validation (errors shown per cell, rows can be excluded) → commit.
- R-IMPORT-2: Commit is all-or-nothing per import of up to 1,000 rows. Larger pastes are refused with a message to split them.
- R-IMPORT-3: Imports exist for: chart of accounts, opening balances, contacts, items, manual journals, invoices and bills (one row per line, grouped by number), bank statement lines. The same parser also lets a user paste rows straight into any line editor.
- R-IMPORT-4: Every list and every report can be copied as tab-separated text (paste back into a sheet), besides printing.

### UX standard

Every feature follows these patterns (Bigcapital's, adapted to the starter's components):

- U-1 List page: `PageHeader` with the primary "Baru" action, a data table with search, facets (status, date range, contact), sort, pagination in the URL, totals in the footer where they make sense, row actions, bulk actions where safe (delete drafts, mark as sent), empty state with a "create the first one" action, and copy as TSV.
- U-2 Detail drawer: clicking a row opens a drawer on the right (full screen on a phone) with the document header, status badge, actions (edit, print, share, record payment, duplicate, delete), and tabs: Detail, Jurnal (the entries it posted), Pembayaran/Terkait (linked documents), Riwayat (F9 audit). The drawer has its own URL (`?view=<id>`), so it can be shared and survives a reload.
- U-3 Form page: full page, header fields at the top, line editor in the middle, totals and notes at the bottom, a sticky action bar: "Simpan draf", "Simpan" (posts), "Simpan & baru", "Simpan & cetak". Leaving with unsaved changes asks first.
- U-4 Line editor: a grid where Tab/Enter move between cells, Enter on the last row adds a row, rows can be reordered and removed, pasting several rows from a sheet fills them, and the totals update as you type. On a phone each line is a card with the same fields.
- U-5 Pickers: account, contact, item, tax, and currency pickers search as you type, show the code and balance or price where useful, and offer "+ Buat baru" that opens a quick-create sheet and selects the result.
- U-6 Global: command palette (⌘K / Ctrl+K) searching documents by number, contacts, items, accounts, and pages; a "Buat baru" menu in the top bar; keyboard shortcuts for new invoice, bill, expense, journal, payment (listed in a help sheet, `?`).
- U-7 Reports: a filter header (period preset, date range, comparison, accounts with zero balance shown or hidden), an indented table with group subtotals, every amount clickable down to the general ledger and from there to the source drawer, print and copy as TSV.
- U-8 Feedback: toasts for success, inline field errors from the server (`field` in the error body), confirm dialogs for destructive actions, skeletons while loading, an error state with retry.
- U-9 Print: every document has a print view (A4, the business profile and logo, terms, bank details for payment) and a public share link (unguessable token, can be revoked) that shows the same view without signing in, with a "Bagikan via WhatsApp" action.

## Features by phase

Each phase file lists its tables, rules, screens, steps, and acceptance criteria. The summary below is the contract; a phase file may refine it but not drop a line without updating this table.

| Phase | Features |
|---|---|
| F0 Foundation | Project setup on the branch; shared UI on `main` (drawer, line editor, money/qty/percent inputs, combobox with quick-create, report table, paste import, command palette, shortcuts); business setup wizard (name, base currency, fiscal year, books start date, timezone, chart of accounts template). |
| F1 General ledger | Chart of accounts (types, codes, parents, active flag, Indonesian template, paste import); posting engine; manual journals (draft/posted, line editor, paste); opening balances; lock date; journal report, general ledger, trial balance; account detail drawer with its entries. |
| F2 Master data | Customers and vendors (profile, terms, opening balance, balance and activity in the drawer); items (service, non-inventory) with prices and accounts, categories, units; tax rates (PPN output/input, inclusive or exclusive prices); paste import for contacts and items. |
| F3 Sales | Estimates (convert to invoice), invoices, sales receipts, payments received (allocation across invoices, overpayment as customer credit), credit notes (apply to invoices, refund), write-off of bad debt; statuses and due dates; print, public link, WhatsApp share, email; AR aging report, customer balance summary. |
| F4 Purchases | Bills, payments made, vendor credits (apply, refund), expenses (paid directly, several lines and accounts); AP aging, vendor balance summary. |
| F5 Cash and bank | Bank and cash accounts list with balances; money in, money out, transfers, owner contribution and drawing; paste bank statement lines; categorize, match to existing payments, exclude; bank rules (conditions → account, auto-apply); simple reconciliation (statement balance vs books, mark entries cleared). |
| F6 Reports | Profit and loss, balance sheet (current-year earnings computed), cash flow (indirect), comparison columns (previous period, previous year), sales by customer/item, purchases by vendor/item, transactions by contact, tax summary (PPN output vs input), dashboard (cash, receivables, payables, profit trend chart). |
| F7 Inventory | Inventory items (quantity on hand, average cost), stock checks on sale, cost of goods sold posted with each sale, inventory adjustments (quantity and value), inventory valuation, stock summary and item movement report, reorder point warning. |
| F8 Multi-currency | Activate currencies, exchange rates (manual entry per date, suggested on documents), foreign-currency documents, contacts and bank accounts; realized exchange gain/loss on payments; unrealized revaluation journal at a date; reports in base currency with foreign balances in detail. |
| F9 Extensions | Recurring invoices, bills, and journals (Durable Object alarm); roles and permissions inside the books; audit log on every document; transaction locking per area (sales, purchases, financial) with temporary unlock; PPh withholding on invoices and bills; QRIS payment link on the public invoice; AI assistant (question answering and draft creation through RPC tools). |

## Acceptance criteria (product level)

Each phase file holds its detailed criteria (`AC-F1-01`, ...). These hold across all phases and are tested from the phase that first makes them possible:

- AC-01 Every source's base debits equal its base credits; the trial balance always balances. Tested by a property-style test that posts random valid documents and by checks after every posting test.
- AC-02 A failed write leaves no partial change (document, entries, allocations, sequence number).
- AC-03 The balance sheet's assets equal liabilities plus equity (current-year earnings included) for any date.
- AC-04 A report amount, followed through general ledger to its sources, adds up to the same number.
- AC-05 Nothing dated on or before the lock date or before the books start date can be created, changed, or deleted.
- AC-06 Two people editing the same document: the second save is refused with 409 and nothing is overwritten.
- AC-07 A document in the base currency posts identical `debit`/`fx_debit` values with `exchange_rate = '1'`; from F8, a foreign document posts base values converted at its rate and still balances.
- AC-08 A backup taken during heavy writing restores to balanced books (starter backup lock covers every posting method).
- AC-09 Every screen works at 360 px wide; every action has Indonesian text; every list, drawer, and form has loading, empty, and error states.
