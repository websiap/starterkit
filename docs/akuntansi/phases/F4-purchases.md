# F4 Purchases

Goal: the buying side, mirroring F3: bills, paying them, vendor credits, and direct expenses, with payables aging.

Status: refined with the user on 2026-11-19 (decisions marked **(decided)**); not started. Needs F3 (done): its shared document helpers, numbering, and UI patterns.

## Decisions

- **(decided)** The document discount of a bill goes to one chosen account, like F3: "Diskon pembelian", picked on `/admin/purchases` (fallback: the template's `5-10100` by code, else a 409 that says where to choose). The cost accounts of the lines stay whole and PPN Masukan is computed after the discount (the same `documentTotals`). The discount shows apart in reports.
- **(decided)** No write-off of payables: a vendor that forgives a debt is recorded as a vendor credit. No `bill_write_offs` table.
- **(decided)** Prints: a cash-out voucher for **payments made** and **expenses** (A4, logo and profile, signature boxes), plus a simple print of a bill for the files. No public link, no print of vendor credits for now. The bank-details block and terms of the sales print do not apply.
- The vendor's opening balance is an allocatable row on the payment form, like F3 (`openingOpen` has a payable twin; the opening balance cannot be lowered below what was allocated).
- A bill line may use an inventory item before F7: it posts to the item's cost account like any other, and F7's ADR 0004 changes inventory items to the inventory asset. Say so on the line (a hint), do not block it.
- The vendor's own invoice number (`vendor_reference`) is unique per vendor, as a warning (the form asks to confirm), not an error. Stored per bill; the list and palette search it.
- No purchase orders, no attachments, no public links, no withholding tax (PPh, F9), no recurring bills (F9).

## Data (`purchases` plugin)

Headers and lines follow F3's shape (`ledger/documents.ts`).
- `purchases_0001_settings`: `purchases_accounts(id = 1, discount_account_id)`, and the `sequences` rows for the four documents.
- `purchases_0002_bills`: `bills` (+ `due_date`, `paid_total`, `credited_total`, `vendor_reference`, status `draft|unpaid|partial|paid`), `bill_lines` (account is the cost account of the item or any expense/asset account).
- `purchases_0003_payments`: `payments_made` (+ `unapplied`), `payment_made_allocations` (a null `bill_id` is the opening balance).
- `purchases_0004_vendor_credits`: `vendor_credits` (+ `applied_total`, `refunded_total`), lines, `vendor_credit_allocations` (with `date`, a null `bill_id` for the opening balance), `vendor_credit_refunds`.
- `purchases_0005_expenses`: `expenses(id, number, date, payment_account_id, contact_id NULL, currency_code, exchange_rate, prices_include_tax, total, reference, notes, version, ...)`, `expense_lines(account_id, description, amount, tax_rate_id)`.

## Postings

| Document | Debit | Credit |
|---|---|---|
| Bill | Line cost accounts (net); PPN Masukan per rate | Payable (contact); discount account (a credit) for the discount; adjustment to the rounding account |
| Payment made | Payable (contact) | Payment account (cash or bank) |
| Vendor credit | Payable (contact) | Line accounts; PPN Masukan (reversed) |
| Vendor credit refund | Payment account (cash or bank) | Payable (contact) |
| Expense | Line accounts; PPN Masukan | Payment account |

(A refund of a vendor credit is money coming back from the vendor: the cash or bank account is debited and the payable credited; the credit's own entry had debited the payable.)

## Rules

Same invariants as F3 (balance ≥ 0, allocations within balances, edit/delete limits, lock date, version, one `write(...)` method inside `posting(...)`). The payable counterparts of every F3 rule apply: no drafts for payments, deposit account must be an active cash or bank account, a bill with payments or credits cannot change vendor, become a draft, drop below what is settled, or be deleted; a credit with anything applied or refunded cannot go below it or change vendor. Sequences: `TG-` bills, `BT-` payments made, `NKP-` vendor credits, `BY-` expenses. A vendor that is also a customer is two contacts (F2): the payable entries carry the vendor's contact id.

## Screens

Lists, drawers, and forms as in F3: **Pembelian → Tagihan / Pembayaran tagihan / Nota kredit pemasok / Pengeluaran**. Expense form is quick: date, paid from, payee (optional), lines (account, description, amount, tax); paste lines. Reports (under Laporan): **Umur hutang**, **Ringkasan saldo pemasok**, and the vendor statement (**Rekening pemasok**), shaped like F3's (`useAsOfDate`, `ReportToolbar`, `ReportTable`; on a phone the total column goes first). Contacts' drawer for vendors: the statement button and `overdue` (what is owed on bills past due; the contacts' SQL gets a bills twin). Home: payables card and "Tagihan jatuh tempo" next to F3's receivables cards. Palette search by number, vendor name, and the vendor's own invoice number. Shortcuts: `shift+B` bill, `shift+X` expense, `shift+M` payment made.

## Steps

- [x] S0 share, do not duplicate: move what both sides need out of `sales`, so `purchases` never imports `sales`. Sales stayed green and an invoice form was browser-checked after the move.
- [x] S1 `purchases` plugin: settings migration, `/admin/purchases` (discount account), sequences, `USED` in `contacts/server.ts`/`items/server.ts`, `SOURCE_NUMBER`, `sourceLink` for every purchase document as each lands (bills done; the others add theirs).
- [x] S2 bills: migration, pure posting (`purchase-entries.ts`), `bills.ts` (list, get, save, delete), RPC, API, tests (postings, discount and tax, balance rule, version, lock, rollback, list filters, vendor reference warning); UI: list, drawer (Detail, Pembayaran, Jurnal), form, print.
- [ ] S3 payments made: allocations (opening balance row included), posting, tests (partial, overpayment, edit changes allocations, delete restores bill balances); UI and voucher print.
- [ ] S4 vendor credits: apply and refund, tests (extends `openingOpen` and `refuseBelowAllocated` for the payable side); UI.
- [ ] S5 expenses: migration, posting with inclusive or exclusive tax, tests; UI with paste lines and voucher print.
- [ ] S6 AP aging, vendor balance summary, vendor statement (`payablesAging` etc., rebuilt from document dates like F3's), `overdue` on vendors; tests that aging totals equal the payable balance at any date, opening balance included (a randomized mix like F3's).
- [ ] S7 home cards, palette search, shortcuts; the home's "Langkah berikutnya" card (still says "Segera") is rewritten.
- [ ] Manual pass in the browser (ego-browser), desktop and 360 px; print preview in Chrome and Safari by the user.

## Acceptance criteria

- AC-F4-01 AP aging total = payable account balance = sum of vendor balances, at any date.
- AC-F4-02 A bill's balance never goes below zero through any sequence of payments, credits, edits, and deletions.
- AC-F4-03 An expense with inclusive PPN posts the tax to PPN Masukan and the net to its accounts, balanced.
- AC-F4-04 A 10% document discount on a bill with two tax rates posts the discount account and a PPN Masukan computed on the discounted bases.
- AC-F4-05 A vendor with an opening balance of 1.000.000 that is paid 400.000 against it shows 600.000 open, as a "Saldo awal" row in the aging and in the payment form; the payable account, the aging, and the vendor's balance stay equal.
- AC-F4-06 A second bill with the same vendor invoice number for the same vendor asks for confirmation; it is saved only when confirmed.

## Log
- 2026-11-19: refined with the user: discount to a chosen "Diskon pembelian" account, no write-off of payables, prints limited to vouchers for payments and expenses plus a simple bill print; steps S0 (share code out of `sales`) and S1 (settings) added; AC-F4-04 to 06.
- 2026-11-19: S0 done (638 tests). Where the shared code went: `items/document-lines.ts` (server: `resolveLines`, `taxAccountsOf`, `totalsOf`, `lineFieldOf`, `writeLines`, `readLines`, `storedTotals`, `LineTable`, `ResolvedLine`; the first two take `side: 'sell' | 'buy'`, which decides `sellable` or `purchasable`, the tax kind a line may not use, and PPN Keluaran or PPN Masukan with the rate's output or input account; it lives in `items` because the items and tax rates are that plugin's), `items/app/document-editor.tsx` (`useDocumentEditor(source, side)`: the buy side offers cost accounts (`lookups.cost`), defaults to `defaultCost`, fills a line from the item's cost price, cost account, purchase tax and description, searches items with `purpose=buy`, and refuses output-only rates), `ledger/document-print.ts` (`documentPrintHtml`, `PrintSpec` now has `partyLabel` instead of guessing it from the title, `PrintParty`, `PrintFormat`), `ledger/document-format.ts` (`formatQuantity`, `formatPercent`), and `DocumentLine` and `DocumentTotalsBlock` in `ledger/documents.ts`. `sales/lines.ts` keeps the sales line tables and binds the shared functions to `'sell'`; `sales/contract.ts`, `sales/format.ts`, and `sales/invoice-print.ts` re-export what moved, so no sales caller changed. New tests: `items/document-lines.test.ts` (both sides). A purchase document uses `resolveLines(..., 'buy')`, `taxAccountsOf(..., 'buy')`, and `useDocumentEditor(source, 'buy')`; its voucher and bill prints use `documentPrintHtml` with `partyLabel: 'Dari'`.
- 2026-11-19: S1 and S2 done (664 tests). Plugin `purchases` (`after: ledger, contacts, items`): migrations `purchases_0001_settings` (`purchases_accounts` with the discount account, and the `sequences` rows `TG-`, `BT-`, `NKP-`, `BY-`) and `purchases_0002_bills` (`bills`, `bill_lines`); `server.ts` (`purchasesAccounts`, `savePurchasesAccounts`, `discountAccount(sql)`: the chosen account, else the template's `5-10100`, else a 409 saying where to choose; it must be an active expense or income account that is not a header), page `/admin/purchases`, API `GET|PUT /api/admin/purchases/accounts`. `purchase-entries.ts` (`billEntries`: the sale's entries with every side swapped, `swapSides` in `ledger/document-entries.ts`, which also holds the shared core `documentEntries` that `sales/sales-entries.ts` now re-exports). `bills.ts` (`listBills`, `billCounts`, `getBill`, `saveBill`, `deleteBill`, `billStatus`, `adjustBillSettled` for S3 and S4; `BILL_LINES`), RPC `purchasesBills|purchasesBillCounts|purchasesBill|purchasesSaveBill|purchasesDeleteBill`, API `GET|POST /api/bills` (`?q=&status=&due=&from=&to=&sort=&page=&contact=`), `GET /api/bills/summary`, `GET|PUT|DELETE /api/bills/:id`. Rules as built: the vendor must be an active vendor (an inactive one is kept only when the bill already had it); the due date defaults to the date plus the vendor's terms; a bill with payments or credits cannot change vendor, become a draft, drop below what is settled, or be deleted; the lock date and the books' start apply to drafts too; a refusal from posting rolls back the bill, its lines, and its number. The vendor's invoice number: a second bill of the same vendor with the same `vendorReference` (compared without case) answers 409 with `confirm: true` until the request carries `confirmDuplicate: true` (AC-F4-06); `LedgerError` and `posting()` got a `confirm` flag for this, and `reply()` already passes it on. `getBill` returns `payments: []` and `credits: []` until S3 and S4 fill them (the types `BillPayment`, `BillCredit` exist). `USED` (contacts and items), `SOURCE_NUMBER`, and `sourceLink` know bills. Pages: `/app/bills` (`BillList` with status tabs and the open and overdue balances, `BillDrawer` with Detail, Pembayaran, and Jurnal tabs), `/app/bills/new` (`?from=<id>` duplicates, `?contact=<id>` prefills the vendor) and `/:id/edit` (`BillForm` with `useDocumentEditor(source, 'buy')`, "Simpan", "Simpan draf" or "Jadikan draf", "Simpan & buat baru", "Simpan & cetak", and a confirm dialog for a repeated vendor invoice number; `BillPages`), print `bill-print.ts` (pure `billPrintHtml`, title TAGIHAN PEMBELIAN, "Dari", "No. faktur pemasok", `PrintSpec.referenceLabel` was added) and `app/bill-print.ts`, nav "Tagihan" under Pembelian, palette "Tagihan pembelian baru" with `shift+B`. Not yet: the drawer's "Catat pembayaran" (S3), the vendor statement link, search by number (S7). Checked in the browser (list, drawer, new, edit, the duplicate dialog, the print window); 360 px is for the manual pass. Tests: `purchases.test.ts` (6), `bills.test.ts` (17: postings, AC-F4-04, inclusive prices, the chosen discount account, refusals, the duplicate rule, drafts, edits, deletion, dates, rollback, the list and counts), `bill-print.test.ts` (3). Not yet tested: a randomized mix with payments and credits (S3, S4).
