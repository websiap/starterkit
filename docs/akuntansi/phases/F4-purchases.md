# F4 Purchases

Goal: the buying side, mirroring F3: bills, paying them, vendor credits, and direct expenses, with payables aging.

Status: outline. Refine with the user before starting. Needs F3 (shared document helpers and UI patterns).

## Data (`purchases` plugin)

Headers and lines follow F3's shape (`ledger/documents.ts`).
- `purchases_0001_bills`: `bills` (+ `due_date`, `paid_total`, `credited_total`, `vendor_reference` = the vendor's invoice number), `bill_lines` (account is the cost account of the item or any expense/asset account).
- `purchases_0002_payments`: `payments_made`, `payment_made_allocations`.
- `purchases_0003_vendor_credits`: `vendor_credits`, lines, allocations, refunds.
- `purchases_0004_expenses`: `expenses(id, number, date, payment_account_id, contact_id NULL, currency_code, exchange_rate, prices_include_tax, total, reference, notes, version, ...)`, `expense_lines(account_id, description, amount, tax_rate_id)`.

## Postings

| Document | Debit | Credit |
|---|---|---|
| Bill | Line cost accounts (net); PPN Masukan per rate | Payable (contact) |
| Payment made | Payable (contact) | Payment account (cash or bank) |
| Vendor credit | Payable (contact) | Line accounts; PPN Masukan (reversed) |
| Vendor credit refund | Refund account | Payable (contact) |
| Expense | Line accounts; PPN Masukan | Payment account |

## Rules

Same invariants as F3 (balance ≥ 0, allocations within balances, edit/delete limits, lock date, version). The vendor's own invoice number is unique per vendor (warning, not error, on duplicates). Sequences: `TG-` bills, `BT-` payments made, `NKP-` vendor credits, `BY-` expenses.

## Screens

Lists, drawers, and forms as in F3: **Pembelian → Tagihan / Pembayaran tagihan / Nota kredit pemasok / Pengeluaran**. Expense form is quick: date, paid from, payee (optional), lines (account, description, amount, tax); paste lines. Reports: **Umur hutang**, **Ringkasan saldo pemasok**. Home: payables card and "Tagihan jatuh tempo". Shortcuts: `shift+B` bill, `shift+X` expense, `shift+M` payment made.

## Steps

- [ ] S1 bills (migration, posting, RPC, tests), UI.
- [ ] S2 payments made (allocations, tests), UI.
- [ ] S3 vendor credits (apply, refund), UI.
- [ ] S4 expenses, UI, paste lines.
- [ ] S5 AP aging, vendor balance summary, vendor statement; home cards; search; shortcuts.
- [ ] Manual pass in the browser, desktop and 360 px.

## Acceptance criteria

- AC-F4-01 AP aging total = payable account balance = sum of vendor balances, at any date.
- AC-F4-02 A bill's balance never goes below zero through any sequence of payments, credits, edits, and deletions.
- AC-F4-03 An expense with inclusive PPN posts the tax to PPN Masukan and the net to its accounts, balanced.

## Log
