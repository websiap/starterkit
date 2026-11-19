# F6 Reports and dashboard

Goal: the financial statements and analysis reports a small business and its accountant need, all reconciling with the ledger, plus a dashboard.

Status: outline. Refine with the user before starting. Needs F5 (cash flow needs bank transactions; the other reports could move earlier if needed).

## Plugin

`reports` reads `ledger_entries` and the document tables; no tables of its own except saved report filters (`reports_0001_presets`, optional: name, report, filters JSON, created_by).

## Reports

All use `ReportTable` and `PeriodPicker`, print and copy as TSV, drill-down to the general ledger and the source drawer, and the options: period, comparison (none, previous period, same period last year, monthly columns for a year), hide zero rows, show account codes.

| Report | Content |
|---|---|
| Laba rugi | Pendapatan, Harga Pokok Penjualan, Laba Kotor, Beban Operasional, Laba Operasional, Pendapatan/Beban Lain-lain, Laba Bersih; percentage of revenue column (option). |
| Neraca | Aset (lancar, tetap, lainnya), Liabilitas (jangka pendek, jangka panjang), Ekuitas (with Laba Ditahan up to the start of the fiscal year and Laba Tahun Berjalan computed); check row "Aset − (Liabilitas + Ekuitas) = 0". |
| Arus kas | Indirect method: net income, changes in receivable, payable, inventory, other current assets and liabilities; investing (fixed assets); financing (equity, long-term liabilities); opening and closing cash = cash and bank balances. |
| Penjualan per pelanggan / per barang | Quantity, amount, average price; from invoices and receipts minus credit notes. |
| Pembelian per pemasok / per barang | Same from bills and expenses minus vendor credits. |
| Transaksi per kontak | Every document and payment per contact over a period with running balance. |
| Ringkasan pajak | Per tax rate: DPP and PPN output (sales) and input (purchases), net payable; drill-down to documents. |
| Rincian akun | Custom: choose accounts and period, entries with filters (contact, source type). |

## Dashboard (home)

Cards: cash and bank total, receivables (overdue), payables (overdue), profit this month vs last month (`StatCard` with delta); chart: income and expense per month for 12 months (`BarChart`); lists: invoices and bills due soon, recent activity. Every card links to its report.

## Steps

- [ ] S1 report engine helpers (`reports/server.ts`: balances by account and period in one query, grouping by account type section, comparison columns), tests against hand-computed fixtures.
- [ ] S2 profit and loss; balance sheet with the current-year earnings rule; tests (AC-03 at several dates, across a fiscal year boundary).
- [ ] S3 cash flow; test that the closing cash equals cash and bank balances.
- [ ] S4 sales and purchases reports, transactions by contact, tax summary.
- [ ] S5 account detail report; saved presets (optional).
- [ ] S6 dashboard.
- [ ] Manual pass in the browser, desktop and 360 px; print preview of each statement.

## Acceptance criteria

- AC-F6-01 Balance sheet balances at any date, including dates in a fiscal year with no closing entries.
- AC-F6-02 Net profit in the profit and loss for a fiscal year equals the change in Laba Tahun Berjalan on the balance sheet.
- AC-F6-03 Cash flow's closing cash equals the sum of cash and bank account balances at the end date.
- AC-F6-04 Every number in a statement, drilled down, adds up to itself.

## Log
