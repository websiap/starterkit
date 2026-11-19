# F3 Sales

Goal: the complete selling cycle for a service or non-stock business: quote, invoice, get paid (fully, partly, in advance), give credit, write off, print and share, and see who owes what.

Status: refined with the user on 2026-11-19, not started. Needs F2. Decisions taken in that session are marked **(decided)**.

## Data (`sales` plugin)

All document headers share: `id, number UNIQUE (per type), contact_id, date, currency_code, exchange_rate, reference, notes, terms, prices_include_tax, subtotal, discount_kind 'percent'|'amount', discount_value, discount_total, adjustment, tax_total, total, status, created_by, created_at, updated_by, updated_at, version`. Lines share: `id, doc_id, line_no, item_id NULL, description, account_id, quantity, unit_price, discount_rate, tax_rate_id NULL, amount`.

- `sales_0001_settings` (S1b): `sales_accounts` (single row: `discount_account_id`, `write_off_account_id`, `ON DELETE SET NULL`) and the `sequences` rows of every sales document (`estimate` PN-, `invoice` INV-, `sales_receipt` KW-, `payment_received` PB-, `credit_note` NK-).
- `sales_0004_estimates`: `estimates` (+ `expiry_date`, `status` draft/sent/accepted/rejected/converted, `converted_invoice_id`, `sent_at`, `share_token UNIQUE NULL`, `viewed_at`), `estimate_lines`. 
- `sales_0002_invoices`: `invoices` (+ `due_date`, `paid_total`, `credited_total`, `written_off_total`, `sent_at`, `share_token UNIQUE NULL`, `viewed_at`, `estimate_id` (a plain integer, no foreign key: the estimates table comes later); a check keeps `paid + credited + written off <= total`), `invoice_lines` (+ `tax_rate`, the rate in hundredths the line was saved with).
- `sales_0005_receipts`: `sales_receipts` (+ `deposit_account_id`; `contact_id` is NULL for a walk-in customer), `sales_receipt_lines`.
- `sales_0003_payments`: `payments_received(id, number, contact_id, date, currency_code, exchange_rate, deposit_account_id, amount, unapplied, reference, notes, version, ...)`, `payment_received_allocations(payment_id, invoice_id NULL, amount)`: `invoice_id NULL` allocates to the customer's opening balance **(decided)**.
- `sales_0006_credit_notes`: `credit_notes` (+ `applied_total`, `refunded_total`), `credit_note_lines`, `credit_note_allocations(credit_note_id, invoice_id NULL, amount, date)` (NULL: the opening balance), `credit_note_refunds(id, credit_note_id, date, account_id, amount, reference)`.
- `sales_0007_write_offs`: `invoice_write_offs(id, invoice_id, date, account_id, amount, memo, created_by, created_at)` **(decided)**: partial, repeatable, removable one by one, each with its own entries (source `write_off`). `invoices.written_off_total` is the sum, kept in the same write.
- Sales accounts: the document discount account and the default write-off account are chosen on one admin page (`/admin/sales`, a single-row table in the sales plugin) **(decided)**; until chosen, the first use looks them up by the template codes `4-10200` and `6-10900` and says so when neither exists. PPN comes from the tax rate's `output_account_id`, else the system `vat_out`; rounding from the system `rounding` account.
- The opening balance of a customer (F2 S5: its line on the opening journal) is not an invoice. Its open amount = opening − allocations with `invoice_id NULL` (payments and credit notes) **(decided)**; it never goes below zero.

Invoice status is derived and stored for listing: `draft`, `unpaid`, `partial`, `paid`, plus `overdue` computed (`due_date < today` and balance > 0); `sent` is a flag.

## Postings

| Document | Debit | Credit |
|---|---|---|
| Invoice | Receivable (contact) = total | Each line's income account = net line amount; PPN Keluaran per rate; document discount: Debit the discount account **(decided)**; adjustment to Selisih Pembulatan |
| Sales receipt | Deposit account = total | Same credits as an invoice |
| Payment received | Deposit account = amount | Receivable (contact) = amount (applied and unapplied; unapplied stays as a credit balance on the contact) |
| Credit note | Income accounts, PPN Keluaran (reversed) | Receivable (contact) |
| Credit note refund | Receivable (contact) | Refund account (cash or bank) |
| Write-off | Beban Piutang Tak Tertagih (or chosen account) | Receivable (contact) |

Estimates post nothing. Applying a payment or a credit note to an invoice posts nothing: the money or credit is already a credit on the contact's receivable; allocation only lowers the invoice's balance.

## Rules

- Invoice: due date from the contact's terms (default 0 = due on receipt) or chosen; balance = total − paid − credited − written off ≥ 0 at all times; editing a posted invoice below `paid_total + credited_total` is refused; deleting one with allocations is refused (remove the payments first).
- Payment received: allocations ≤ each invoice's balance, total allocations ≤ amount; the remainder is unapplied credit that can be applied later (edit the payment) — Bigcapital behaviour. Payments in the base currency only until F8.
- Credit note: applied to invoices of the same contact, up to each balance; remainder refundable.
- Document discount **(decided)**: `discount_kind` percent or amount, taken off the sum of the lines; the tax base (DPP) and PPN are computed after it, with the discount split across tax rates in proportion to each rate's net (remainder to the largest group), then `taxGroups` as usual.
- Estimate → invoice: copies lines; the estimate becomes `converted` and links to the invoice.
- Sales receipt: no contact balance; deposit account must be cash or bank.
- Sequences: `PN-` estimates, `INV-` invoices, `KW-` receipts, `PB-` payments, `NK-` credit notes.
- Public link **(decided: estimates and invoices)**: `share_token` (random, 32 bytes base64url, stored as is so the link can be shown again) created on first share; `/i/<token>` (invoice) and `/q/<token>` (estimate) are public pages showing the print view (the invoice with its balance); revoking creates a new token. Viewing marks `viewed_at`. Receipts, credit notes, and payments are print only.
- Sharing is WhatsApp (`wa.me/<whatsapp or phone>?text=` with the link) and copy link. **Email is not in F3** **(decided)**; it moves to F9 with the PDF.
- Sequence settings (R-NUM-2) are not built yet: `/admin/sequences` (prefix, next number, padding per document type) comes in S1b.
- Credit limit warning is not in F3 (`credit_limit` stays unused for now).

## Screens

- **Penjualan → Penawaran / Faktur / Kuitansi / Pembayaran diterima / Nota kredit**: lists per U-1 with status tabs (Semua, Draf, Belum dibayar, Jatuh tempo, Lunas), totals in the footer; drawers per U-2 (Detail, Pembayaran, Jurnal); form pages per U-3 with the line editor (item combobox fills description, price, account, tax; quantity; price; discount %; tax; amount), document discount and adjustment, inclusive/exclusive switch, totals block (subtotal, discount, DPP and PPN per rate, adjustment, total, paid, balance).
- Invoice drawer actions: record payment (opens the payment form prefilled), apply credit, write off, print, share link, WhatsApp, duplicate. Estimate drawer: print, share link, WhatsApp, mark sent/accepted/rejected, convert to invoice.
- Payment form: contact, date, deposit account, amount (default: sum of selected), table of the contact's open invoices with "full" toggles and amounts, preceded by a "Saldo awal" row when the customer has an open opening balance.
- Print view (A4): logo, business profile, document details, contact, lines, totals, bank details, terms, footer; styles in print CSS; `Simpan & cetak` opens it. The profile gains a **logo** (the one uploaded file of the project) and a **bank details** text **(decided)**, in Pengelolaan next to the other profile settings.
- Customer drawer gains: open invoices, unapplied credit, statement (all documents and balance over a period, printable).
- Reports (under Laporan): **Umur piutang** (buckets current, 1–30, 31–60, 61–90, > 90 days by due date, per customer, drill-down to invoices), **Ringkasan saldo pelanggan**. An opening balance shows as its own "Saldo awal" row per customer, in the > 90 days bucket **(decided)**.
- Home: receivables card (total, overdue) and "Faktur jatuh tempo" list.
- Shortcuts: `shift+I` invoice, `shift+E` estimate, `shift+R` receipt, `shift+P` payment received.

## Steps

- [x] S1 shared document helpers: `ledger/documents.ts` (`documentTotals`, `splitProportional`, `addDays`, `parseDocumentLines`, `parseDocumentBody`) and `ledger/numbering.ts` (`nextNumber`, `claimNumber`), with tests (464 green); `purchases` uses them too, so they do not live in `sales`.
- [x] S1b sequence settings page `/admin/sequences` (R-NUM-2, in `ledger`) and the `/admin/sales` accounts page (discount, write-off; the new `sales` plugin); tests that a typed number must be unique per type. Not yet looked at in a browser: do it in the manual pass.
- [x] S2 invoices: migration `sales_0002_invoices`, `sales/invoice-entries.ts` (pure posting function), `sales/invoices.ts` (list, get, save, delete), RPC `salesInvoices`, `salesInvoice`, `salesSaveInvoice`, `salesDeleteInvoice`, API `/api/invoices`; tests (postings, document discount and tax, balance rule, version, lock, rollback, list filters).
- [x] S3a invoice list and drawer (status tabs with counts, open and overdue balances above the list, Detail and Jurnal tabs). The list has no totals footer: `DataTable` is a starter component without a footer slot, so the balances sit above it; add a `footer` slot on `main` if the footer is wanted. Edit, duplicate, and "Faktur baru" arrive with S3b, print with S3c.
- [x] S3b invoice form page with the line editor, totals block, and the save actions "Simpan", "Simpan draf" ("Jadikan draf" when posted), "Simpan & buat baru"; "Simpan & cetak" (added in S3c).
- [x] S3c print view; logo upload and bank details in the business profile.
- [x] S4 payments received: migration, allocation rules (including the opening balance row), posting, tests (partial, overpayment, edit changes allocations, delete restores invoice balances, opening balance); UI.
- [ ] S5 estimates and conversion; sales receipts.
- [ ] S6 credit notes: apply, refund; tests.
- [ ] S7 write-offs (own table); tests (partial, repeated, removal restores balance, never below zero).
- [ ] S8 public link pages (`/i/`, `/q/`), WhatsApp, copy link; tests that a revoked token answers 404 and that the page never shows other documents.
- [ ] S9 AR aging, customer balance summary, customer statement; tests that aging totals equal the receivable balance, opening balances included. The contacts' `overdue` comes from here.
- [ ] S10 home cards, command palette search by number, shortcuts (`shift+I`, `shift+E`, `shift+R`, `shift+P`); `USED` in `contacts/server.ts` and `items/server.ts`, `SOURCE_NUMBER` and `sourceLink` learn the new documents (each of S2 to S7 adds its own as it lands).
- [ ] Manual pass in the browser, desktop and 360 px; print preview in Chrome and Safari.

## Acceptance criteria

- AC-F3-01 An invoice of 3 lines with two tax rates, inclusive prices, a 5% document discount and an adjustment posts balanced entries whose PPN Keluaran equals the totals block.
- AC-F3-02 An invoice's balance never goes below zero through any sequence of payments, credits, write-offs, edits, and deletions.
- AC-F3-03 Deleting a payment restores every allocated invoice's balance and status.
- AC-F3-04 Unapplied payment credit appears on the contact and as a credit in the receivable account.
- AC-F3-05 AR aging total = receivable account balance = sum of customer balances, at any date.
- AC-F3-06 The public link shows only its invoice, works signed out, and stops working once revoked.
- AC-F3-07 Converting an estimate twice is refused.
- AC-F3-08 A customer with an opening balance of 1.000.000 who pays 400.000 against it shows 600.000 open, as a "Saldo awal" row in the aging and in the payment form; the receivable account, the aging, and the customer's balance stay equal.
- AC-F3-09 Two partial write-offs on one invoice, then removing the first, leave the invoice's balance and the entries consistent; a write-off above the balance is refused.
- AC-F3-10 A 10% document discount on an invoice with two tax rates posts the discount account and a PPN Keluaran computed on the discounted bases.

## Log
- 2026-11-19: refined with the user: opening balance as an allocatable row, document discount to a chosen account with tax after discount, write-offs in their own table, public link for estimates too, logo and bank details in the profile, email moved to F9; steps S1b and S3a-c added.
- 2026-11-19: S1 done. `documentTotals` returns per-line `nets` (income before tax and before the document discount, so postings are: Dr receivable `total`, Dr discount `discountTotal`, Cr income `nets`, Cr tax per group, adjustment on the rounding account); a randomized test checks that this balances. Number assignment moved out of `ledger/server.ts` into `numbering.ts`; `saveJournal` uses `claimNumber`.
- 2026-11-19: S1b done. `ledger/sequences.ts` (labels, `parseSequence`), `numbering.ts` (`listSequences`, `updateSequence`), API `GET /api/admin/ledger/sequences` and `PUT /api/admin/ledger/sequences/:docType`, page `/admin/sequences` ("Penomoran"). New `sales` plugin: migration `sales_0001_settings` (the later migrations moved down one number), `salesAccounts`/`saveSalesAccounts`/`salesAccount(sql, 'discount'|'writeOff')` (the chosen account, else the template one by code, else a 409 that says where to choose), API `GET|PUT /api/admin/sales/accounts`, page `/admin/sales` ("Penjualan").
- 2026-11-19: S2 done (505 tests). Migrations renumbered by build order: invoices 0002, payments 0003, estimates 0004, receipts 0005, credit notes 0006, write-offs 0007. Decisions while building: a line keeps the tax rate (hundredths) it was saved with; tax rates of one percentage on an invoice must post to one account (refused otherwise); inactive items, tax rates, and customers are refused unless the invoice already had them; an invoice with payments, credits, or write-offs cannot change customer, become a draft, or drop below what is settled, and cannot be deleted; locked dates apply to drafts too. The list takes `status=draft,unpaid,partial,paid`, `due=overdue`, `contact=<id>`, `q`, `sort`. `invoiceStatus(total, settled)` in `invoices.ts` is for S4 to reuse. `USED` (contacts, items) and `SOURCE_NUMBER` know invoices; `sourceLink` learns them in S3a.
- 2026-11-19: S3a done. `/app/invoices` (`InvoiceList`, `InvoiceDrawer`, `invoice-ui.tsx`: status badge, quantity and percent formats), nav Faktur under Penjualan, `GET /api/invoices/summary` (`InvoiceCounts`), the list takes `from` and `to` (invoice date), `sourceLink` knows `invoice`. Checked in the browser at desktop and 360 px, plus `/admin/sequences` and `/admin/sales` from S1b.
- 2026-11-19: S3b done. `/app/invoices/new` (`?from=<id>` duplicates, `?contact=<id>` prefills the customer) and `/app/invoices/:id/edit` (`InvoiceForm`, `InvoicePages`), "Faktur baru", edit and duplicate in the list and drawer, `shift+I`. Line columns: item (optional, fills description, price, account, and tax from the item), description, income account, quantity, price, line discount %, tax, amount. The due date follows the date and the customer's terms until typed by hand. The totals block is a preview from `documentTotals`. `GET /api/contacts/search` and `/api/items/search` now list the first few for a `kind` or `purpose` when `q` is empty (a picker just opened). The editor sits in a `w-0 min-w-full` box because `LineEditor`'s wide grid otherwise stretches the page (a starter fix is worth making on `main`: scroll container with `min-w-0`, and `relative` on it for its `sr-only` labels). Browser-checked at desktop and 360 px.
- 2026-11-19: S3c done. `sales/invoice-print.ts` (pure `invoicePrintHtml`, so the public page of S8 shows the same document; every value escaped), `sales/app/invoice-print.ts` (`printInvoice`: fetches the profile and the customer, then `printHtml`), `Cetak` in the drawer, `Simpan & cetak` in the form. Business profile: `business.bank` and `business.footer` settings, `GET /api/ledger/profile` (any signed-in account), the logo as a data URL in its own table `business_logo` (`ledger_0005_logo`) instead of a setting, because the settings API is for forms and a hidden setting could not be uploaded without writing the starter's table; `PUT /api/admin/ledger/logo`, page `/admin/logo` ("Logo usaha"; scales the picked image to 480 × 160 in the browser, PNG else JPEG, at most 150.000 characters; SVG is refused). `formatQuantity`, `formatPercent`, `invoiceStatusText` moved to `sales/format.ts`. Print preview checked as rendered HTML in the browser; the browser's own print dialog (Chrome and Safari) is for the manual pass.
- 2026-11-19: S4 done. Migration `sales_0003_payments` (`payments_received`, `payment_received_allocations` with a null `invoice_id` for the opening balance), `sales/payment-entries.ts` (pure: Dr deposit account, Cr receivable with the customer, both for the whole amount), `sales/payments.ts` (`listPayments`, `getPayment`, `openItems`, `openingOpen`, `savePayment`, `deletePayment`), RPC `salesPayments|salesPayment|salesOpenItems|salesSavePayment|salesDeletePayment`, API `GET|POST /api/payments` (`?q=&credit=open&from=&to=&contact=`), `GET|PUT|DELETE /api/payments/:id`, `GET /api/payments/open?contact=&payment=`. Rules as built: no drafts; the deposit account must be an active cash or bank account; allocations are checked after the payment's own old ones are taken back, so editing moves money between invoices (an invoice's `version` goes up when a payment touches it); a payment can change customer; the opening balance open for a payment is `opening - allocations of other payments` and the opening balance cannot be lowered below what was allocated, from the customer form or the opening balance page (`refuseBelowAllocated` in `ledger/server.ts`); `SOURCE_NUMBER`, `USED`, and `sourceLink` know payments; the invoice detail has `payments` and its drawer a Pembayaran tab and "Catat pembayaran". Pages: `/app/payments` (list, drawer), `/app/payments/new` (`?invoice=<id>` pays an invoice, `?contact=<id>`) and `/:id/edit`, nav "Pembayaran diterima", `shift+P`. A randomized test of 90 steps (payments, edits, deletes, invoice edits and deletes) checks after every step that paid totals equal their allocations, balances stay in range, and the receivable equals what is owed. S6 (credit notes) must extend `openingOpen` and `refuseBelowAllocated` with `credit_note_allocations` rows that have a null invoice.
