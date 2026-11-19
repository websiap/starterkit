# F3 Sales

Goal: the complete selling cycle for a service or non-stock business: quote, invoice, get paid (fully, partly, in advance), give credit, write off, print and share, and see who owes what.

Status: not started. Needs F2.

## Data (`sales` plugin)

All document headers share: `id, number UNIQUE (per type), contact_id, date, currency_code, exchange_rate, reference, notes, terms, prices_include_tax, subtotal, discount_kind 'percent'|'amount', discount_value, discount_total, adjustment, tax_total, total, status, created_by, created_at, updated_by, updated_at, version`. Lines share: `id, doc_id, line_no, item_id NULL, description, account_id, quantity, unit_price, discount_rate, tax_rate_id NULL, amount`.

- `sales_0001_estimates`: `estimates` (+ `expiry_date`, `status` draft/sent/accepted/rejected/converted, `converted_invoice_id`), `estimate_lines`.
- `sales_0002_invoices`: `invoices` (+ `due_date`, `paid_total`, `credited_total`, `written_off_total`, `sent_at`, `share_token UNIQUE NULL`, `estimate_id NULL`), `invoice_lines`.
- `sales_0003_receipts`: `sales_receipts` (+ `deposit_account_id`), `sales_receipt_lines`.
- `sales_0004_payments`: `payments_received(id, number, contact_id, date, currency_code, exchange_rate, deposit_account_id, amount, unapplied, reference, notes, version, ...)`, `payment_received_allocations(payment_id, invoice_id, amount)`.
- `sales_0005_credit_notes`: `credit_notes` (+ `applied_total`, `refunded_total`), `credit_note_lines`, `credit_note_allocations(credit_note_id, invoice_id, amount, date)`, `credit_note_refunds(id, credit_note_id, date, account_id, amount, reference)`.
- `sales_0006_write_offs`: on `invoices` (`written_off_at`, `write_off_account_id`) or a separate row per write-off; decided in S7.

Invoice status is derived and stored for listing: `draft`, `unpaid`, `partial`, `paid`, plus `overdue` computed (`due_date < today` and balance > 0); `sent` is a flag.

## Postings

| Document | Debit | Credit |
|---|---|---|
| Invoice | Receivable (contact) = total | Each line's income account = net line amount; PPN Keluaran per rate; document discount to Diskon Penjualan (or spread, decided in S2); adjustment to Selisih Pembulatan |
| Sales receipt | Deposit account = total | Same credits as an invoice |
| Payment received | Deposit account = amount | Receivable (contact) = amount (applied and unapplied; unapplied stays as a credit balance on the contact) |
| Credit note | Income accounts, PPN Keluaran (reversed) | Receivable (contact) |
| Credit note refund | Receivable (contact) | Refund account (cash or bank) |
| Write-off | Beban Piutang Tak Tertagih (or chosen account) | Receivable (contact) |

Estimates post nothing.

## Rules

- Invoice: due date from the contact's terms (default 0 = due on receipt) or chosen; balance = total − paid − credited − written off ≥ 0 at all times; editing a posted invoice below `paid_total + credited_total` is refused; deleting one with allocations is refused (remove the payments first).
- Payment received: allocations ≤ each invoice's balance, total allocations ≤ amount; the remainder is unapplied credit that can be applied later (edit the payment) — Bigcapital behaviour. Payments in the base currency only until F8.
- Credit note: applied to invoices of the same contact, up to each balance; remainder refundable.
- Estimate → invoice: copies lines; the estimate becomes `converted` and links to the invoice.
- Sales receipt: no contact balance; deposit account must be cash or bank.
- Sequences: `PN-` estimates, `INV-` invoices, `KW-` receipts, `PB-` payments, `NK-` credit notes.
- Public link: `share_token` (random, 32 bytes base64url) created on first share; `/i/<token>` public page shows the print view and the balance; revoking creates a new token. Viewing marks `viewed_at`.
- Email (optional in this phase): send the public link through Cloudflare Email Sending if the binding is configured; otherwise the action is hidden. WhatsApp share opens `wa.me/<phone>?text=` with the link.

## Screens

- **Penjualan → Penawaran / Faktur / Kuitansi / Pembayaran diterima / Nota kredit**: lists per U-1 with status tabs (Semua, Draf, Belum dibayar, Jatuh tempo, Lunas), totals in the footer; drawers per U-2 (Detail, Pembayaran, Jurnal); form pages per U-3 with the line editor (item combobox fills description, price, account, tax; quantity; price; discount %; tax; amount), document discount and adjustment, inclusive/exclusive switch, totals block (subtotal, discount, DPP and PPN per rate, adjustment, total, paid, balance).
- Invoice drawer actions: record payment (opens the payment form prefilled), apply credit, write off, print, share link, WhatsApp, email, duplicate, convert estimate.
- Payment form: contact, date, deposit account, amount (default: sum of selected), table of the contact's open invoices with "full" toggles and amounts.
- Print view (A4): logo, business profile, document details, contact, lines, totals, bank details, terms, footer; styles in print CSS; `Simpan & cetak` opens it.
- Customer drawer gains: open invoices, unapplied credit, statement (all documents and balance over a period, printable).
- Reports (under Laporan): **Umur piutang** (buckets current, 1–30, 31–60, 61–90, > 90 days by due date, per customer, drill-down to invoices), **Ringkasan saldo pelanggan**.
- Home: receivables card (total, overdue) and "Faktur jatuh tempo" list.
- Shortcuts: `shift+I` invoice, `shift+E` estimate, `shift+R` receipt, `shift+P` payment received.

## Steps

- [ ] S1 shared document helpers in `ledger/documents.ts` (totals from lines with `money.ts`, line validation, number assignment from `sequences`) with unit tests; `purchases` uses them too, so they do not live in `sales`.
- [ ] S2 invoices: migration, posting function (pure, tested), RPC (save draft/posted, edit, delete, list with status), tests (postings, balance rule, version, lock).
- [ ] S3 invoice UI: list, drawer, form page, print view.
- [ ] S4 payments received: migration, allocation rules, posting, tests (partial, overpayment, edit changes allocations, delete restores invoice balances); UI.
- [ ] S5 estimates and conversion; sales receipts.
- [ ] S6 credit notes: apply, refund; tests.
- [ ] S7 write-off; tests.
- [ ] S8 public link page, WhatsApp, email (if configured); tests that a revoked token answers 404 and that the page never shows other documents.
- [ ] S9 AR aging, customer balance summary, customer statement; tests that aging totals equal the receivable balance.
- [ ] S10 home cards, command palette search by number, shortcuts.
- [ ] Manual pass in the browser, desktop and 360 px; print preview in Chrome and Safari.

## Acceptance criteria

- AC-F3-01 An invoice of 3 lines with two tax rates, inclusive prices, a 5% document discount and an adjustment posts balanced entries whose PPN Keluaran equals the totals block.
- AC-F3-02 An invoice's balance never goes below zero through any sequence of payments, credits, write-offs, edits, and deletions.
- AC-F3-03 Deleting a payment restores every allocated invoice's balance and status.
- AC-F3-04 Unapplied payment credit appears on the contact and as a credit in the receivable account.
- AC-F3-05 AR aging total = receivable account balance = sum of customer balances, at any date.
- AC-F3-06 The public link shows only its invoice, works signed out, and stops working once revoked.
- AC-F3-07 Converting an estimate twice is refused.

## Log
