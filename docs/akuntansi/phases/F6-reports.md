# F6 Reports and dashboard

Goal: the financial statements and analysis reports a small business and its accountant need, all reconciling with the ledger, plus a dashboard.

Status: refined with the user on 2026-11-20 (decisions marked **(decided)**); S1 to S3 done. Needs F5 (done).

## Decisions

- **(decided)** A new `reports` plugin (`after: ledger, contacts, items, sales, purchases, banking`) holds every new F6 report and the shared period and comparison engine. Plugins share one SQLite database and a disabled plugin's migrations still run, so reading the sales, purchases, and banking tables from it is safe (as `USED` in `contacts/server.ts` and `SOURCE_NUMBER` in `ledger/server.ts` already do). Its tests may create documents through the other plugins' RPC to test its own output. The reports that exist (trial balance, general ledger, journal, AR/AP aging, customer and vendor balances and statements) stay where they are. Dashboard cards are contributed to the ledger's `Home` by each plugin, as today.
- **(decided)** No closing entries. Retained earnings and current-year earnings are computed when read: **Laba Ditahan** = the balance of the `retained_earnings` account (3-20000) + net profit of every fiscal year before the one holding the report date; **Laba Tahun Berjalan** = net profit from the start of that fiscal year (`fiscal_start_month`) to the report date. Corrections to past years carry through at once; the lock date protects closed periods.
- **(decided)** Comparison options: none, previous period, same period last year, and monthly columns. Monthly columns follow the fiscal year holding the end date: the profit and loss shows 12 months and a Total column; the balance sheet shows each month-end balance, no Total; the percentage-of-revenue column is off in this mode; the cash flow has no monthly mode. For the balance sheet, "previous period" means the end date of the previous period.
- **(decided)** Cash flow by the indirect method only. Classification is fixed by account type, with no per-account override: **operating** = current assets other than cash and bank, and every current liability (credit card and tax payable included); **investing** = fixed assets and other non-current assets; **financing** = long-term liabilities and equity (owner contributions and drawings included). Cash = accounts of type `cash` and `bank` only.
- **(decided)** Tax summary is PPN only (no PPh, which is F9): per tax rate, DPP and PPN output (invoices and sales receipts less credit notes), DPP and PPN input (bills and expenses less vendor credits), and the net (kurang/lebih bayar), by document date, with a check row against the movement of the PPN output and input accounts in the ledger, and a drill-down to the documents. Deposits to the tax office are not shown (the balance sheet shows what is left).
- **(decided)** No saved presets (no `reports_0001_presets`): a report's filters live in the URL.
- **(decided)** "Transaksi per kontak" is dropped: the customer and vendor statements already list every document and payment per contact with a running balance.
- **(decided)** "Rincian akun" is dropped: the general ledger (in `ledger`) gains filters for several accounts, a contact, and source types instead.
- **(decided)** Profit and loss and balance sheet have a **Ringkas/Rinci** switch: Ringkas shows the sections only; Rinci (the default) shows the account tree with a subtotal per parent (`accountSections`). Account codes and the percentage-of-revenue column (profit and loss) are options, off by default.
- **(decided)** Accrual basis only (no cash-basis profit and loss).
- **(decided)** Sales and purchases reports (per customer, per vendor, per item) show amounts without PPN, after the document discount split across the lines (what reaches the income or expense accounts), less credit notes or vendor credits, by document date; quantity and average price per item; lines without an item go under "Tanpa barang".
- **(decided)** Every signed-in user sees every report and the dashboard until F9 brings roles.
- **(decided)** `ledger_entries` gets a `posted_at` column (migration `ledger_0006_posted_at`, nullable; `ledger_0003` was taken by journals), set by `postEntries` (the only writer). Existing rows are filled from their source's `updated_at` through a `CASE source_type` (the `SOURCE_NUMBER` pattern) in `reports_0001_posted_at_backfill`, not in the ledger: on a fresh database the ledger's migrations run before the sales, purchases, and banking tables exist, so a backfill naming them would fail there. The source's `updated_at`, or `created_at` for refunds and write-offs (they have no `updated_at`); a source that no longer exists keeps NULL. No `posted_by` (the source has `updated_by`; a full audit log is F9). Because an edit reposts, `posted_at` means "last posted".
- **(decided)** Home becomes the dashboard (no separate page); "Langkah berikutnya" shows only while the books are empty.

## Reports

All use `ReportTable` and `PeriodPicker`, print (portrait; landscape in monthly mode) and copy as TSV, scroll sideways at 360 px like the other reports, and drill down: every amount in a statement opens the general ledger for that account and period, and from there the source drawer.

| Report | Content |
|---|---|
| Laba rugi | Pendapatan, Harga Pokok Penjualan, Laba Kotor, Beban Operasional, Laba Operasional, Pendapatan/Beban Lain-lain, Laba Bersih; options: comparison, Ringkas/Rinci, account codes, percentage of revenue, hide zero rows. |
| Neraca | Aset (lancar, tetap, lainnya), Liabilitas (jangka pendek, jangka panjang), Ekuitas (with Laba Ditahan and Laba Tahun Berjalan computed); check row "Aset − (Liabilitas + Ekuitas) = 0"; options as above, at a date. |
| Arus kas | Indirect method: net income, changes in receivable, payable, inventory, other current assets and liabilities; investing; financing; opening and closing cash = cash and bank balances. |
| Penjualan per pelanggan / per barang | Quantity, amount, average price; from invoices and receipts less credit notes. |
| Pembelian per pemasok / per barang | The same from bills and expenses less vendor credits. |
| Ringkasan pajak | Per tax rate: DPP and PPN output and input, net; check row against the ledger; drill-down to documents. |
| Buku besar (extended, in `ledger`) | New filters: several accounts, contact, source types. |

## Dashboard (home)

No period picker. Cards: cash and bank total, receivables (overdue), payables (overdue), net profit this month vs last month (`StatCard` with delta in Rp and %). Chart: income vs expense (cost of sales + expenses + other expenses) per month for the last 12 months up to this month (`BarChart`). Lists: invoices and bills due in the next 7 days (at most 5 each, "lihat semua"), and the 10 sources last posted (by `posted_at`). Every card, bar, and list links to its report or document with the same period.

## Steps

- [x] S1 `reports` plugin; engine helpers: `periods.ts` (pure: `columnsFor`, `previousPeriod`, `sameLastYear`, `monthlyPeriods`, `fiscalYearStart`), `statement.ts` (pure: `statementSections` groups values per column into the sections and account tree with subtotals, `hideZero`), `engine.ts` (`balancesByAccount` one query per column, `earnings`, `netProfit`, `fiscalStartMonth`); `ledger_0006_posted_at` set by `postEntries`, and its backfill `reports_0001_posted_at_backfill`; tests against hand-computed fixtures (a fiscal year starting in July).
- [x] S2 profit and loss; balance sheet with the computed retained and current-year earnings; pages; tests (AC-F6-01 at several dates, across a fiscal year boundary, with a fiscal year not starting in January; AC-F6-02). `reports/statements.ts` (`profitLoss`, `balanceSheet`), `contract.ts` (`parseStatementQuery`, `ProfitLoss`, `BalanceSheet`), RPC `reportsProfitLoss|reportsBalanceSheet`, API `GET /api/reports/profit-loss|balance-sheet?from=&to=&compare=none|previous|last_year|monthly&hide=1`, pages `/app/reports/profit-loss|balance-sheet` (`ProfitLossReport`, `BalanceSheetReport`, `statement-ui.tsx`), `client.ts` (nav group Laporan). Options in the URL: `compare`, `detail=summary`, `codes=1`, `pct=1`, `hide=1`. Checked in the browser on a scratch database (desktop only: drill-down, comparison, monthly, hide zero); 360 px and print preview are left to the final manual pass.
- [x] S3 cash flow; page; test that the closing cash equals cash and bank balances (AC-F6-03). `statements.ts` `cashFlow`, RPC `reportsCashFlow`, API `GET /api/reports/cash-flow?from=&to=&compare=none|previous|last_year` (`monthly` counts as none), page `/app/reports/cash-flow` (`CashFlowReport`), `StatementControls` takes `monthly` and `zero` to leave those options out. Every account that is not income or expense moves cash by minus its movement, so the lines add up to the change of cash and bank exactly; `difference` (closing cash less the cash and bank balances) is shown as an error when not zero.
- [ ] S4 sales per customer and per item, purchases per vendor and per item, tax summary; pages; tests that the sales and purchases totals equal the income and expense accounts' movements and the tax summary equals the PPN accounts'.
- [ ] S5 general ledger filters (several accounts, contact, source types) in `ledger`.
- [ ] S6 dashboard on Home (cards, chart, due-soon lists, recent activity).
- [ ] Manual pass in the browser, desktop and 360 px; print preview of each statement.

## Acceptance criteria

- AC-F6-01 Balance sheet balances at any date, including dates in a fiscal year with no closing entries.
- AC-F6-02 Net profit in the profit and loss for a fiscal year equals the change in Laba Tahun Berjalan on the balance sheet.
- AC-F6-03 Cash flow's closing cash equals the sum of cash and bank account balances at the end date.
- AC-F6-04 Every number in a statement, drilled down, adds up to itself.
- AC-F6-05 Sales and purchases reports and the tax summary agree with the ledger accounts they summarize for the same period.

## Log

- 2026-11-20: Refined with the user (decisions above): a `reports` plugin; computed retained earnings; all comparison options; indirect cash flow with fixed classification; PPN-only tax summary; no presets; "Transaksi per kontak" and "Rincian akun" dropped (general ledger filters instead); Ringkas/Rinci; accrual only; `posted_at` on `ledger_entries`; Home becomes the dashboard.
- 2026-11-20: S1 done. `posted_at` migration is `ledger_0006_posted_at` (0003 was taken); the backfill is `reports_0001_posted_at_backfill` because it names tables of plugins that run after the ledger. The plugin has no RPC, routes, or pages yet: S2 adds them. 832 tests green.
- 2026-11-20: S2 done. Decisions made while building: the balance sheet takes a period like the profit and loss (its end date is the report date, its start only defines "previous period"), and each of its columns carries the start of its fiscal year as `from`, so a drill-down opens the general ledger at the account's closing balance. Laba Ditahan is the retained earnings account's own row with the earlier years' profit added; Laba Tahun Berjalan is a computed last row of Ekuitas (id 0, not clickable). `earnings()` also returns `prior`. `printHtml`/`printReport`/`ReportToolbar` gained `landscape` and `subtitle`; printed first columns keep their indentation. The zero rows are shown by default (as in the other reports), `hide=1` leaves them out. 847 tests green.
- 2026-11-20: S3 done. Lines are listed per account (accounts that did not move are left out), ordered by code; net profit is the movement of income and expense in the period. Checked in the browser on the scratch database (desktop). 853 tests green.
