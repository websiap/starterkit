# F5 Cash and bank

Goal: see every cash and bank account with its balance, record money movements that are not sales or purchases, bring in bank statements by pasting, and clear them by categorizing, matching, creating the missing document, or applying rules; then reconcile.

Status: in progress (S1 and S2 done). Refined with the user on 2026-11-19 (decisions marked **(decided)**). Needs F4 (done).

## Decisions

- **(decided)** Statement paste reads the header and guesses each column (tanggal, keterangan, referensi, debit, kredit, mutasi/jumlah with a sign or a `CR`/`DB` mark, saldo); the preview shows what each column was read as and the user can change it. Dates `DD/MM/YYYY`, `DD-MM-YYYY`, `DD/MM` (year from the paste's period, asked when missing), `YYYY-MM-DD`, and Indonesian month names (`5 Jan 2026`, `05 Januari 2026`). Amounts in Indonesian (`1.250.000,00`) or plain form. No per-bank presets; a real sample from the user's bank goes into the tests when it is available.
- **(decided)** A line with no recorded transaction can **create the document from the line**: "Buat pembayaran diterima" (money in) and "Buat pembayaran tagihan" (money out) open the F3/F4 payment form with the date, the account, and the amount filled in; after saving, the line is matched to the new payment. Everything else is **Kategorikan** (a money-in or money-out transaction to an account that is not a receivable, payable, cash, or bank account).
- **(decided)** Bank rules are in F5, simple: conditions on keterangan, referensi, and amount, direction in/out/any, all/any of the conditions; order by up and down buttons (no drag); auto-apply on paste per rule; a "coba pada mutasi yang ada" preview. A rule only categorizes; it never matches.
- **(decided)** Reconciliation is the last step of F5. Undoing one is for the admin only, newest first.
- **(decided)** Matching is one line to one transaction. The one exception is a transfer between two of the business's own accounts: one line in each account's statement can be matched to the same transfer.
- **(decided)** Payments received and payments made get an optional **bank fee** (`fee`), so a line that is the payment less the bank's charge can be matched (see Postings).
- **(decided)** Five kinds of transaction, each with its own form and label: **Uang masuk**, **Uang keluar**, **Transfer antar akun**, **Setoran modal** (owner contribution), **Prive** (owner drawing).
- Matching works on the ledger, not on document tables: a candidate is any source whose entries on the line's account add up to the line's amount (debit minus credit, signed like the line), so payments received and made, sales receipts, expenses, credit-note and vendor-credit refunds, bank transactions, and manual journals on that account are all candidates without the banking plugin knowing each table. `SOURCE_NUMBER` names them.
- A match or a cleared item is checked when it is read: if its source no longer has entries on that account with that amount (edited or deleted), the line shows as **Baru** again with the note "Transaksi yang dicocokkan berubah atau dihapus", and the reconciliation shows the item as changed. No other plugin has to know about banking (no hooks into F3/F4 deletes).
- Receivables and payables do not move here: a counter account may not be a receivable or payable account (the same rule as manual journals since the F3 review); customer and vendor money goes through payments, created from the line when needed.
- Cash and bank accounts are ledger accounts of type `cash` or `bank`; this plugin adds screens and documents, not a second account list. One currency (the base currency) until F8.
- No bank feeds or file upload (paste only), no cheque handling, no petty-cash vouchers beyond the print of a transaction.

## Data (`banking` plugin, `after: ledger, contacts`)

- `banking_0001_transactions`: `bank_transactions(id, number, kind 'money_in'|'money_out'|'transfer'|'owner_contribution'|'owner_drawing', date, account_id, counter_account_id, contact_id NULL, amount > 0, currency_code, exchange_rate, reference, memo, created_by, created_at, updated_by, updated_at, version)`. For a transfer, `account_id` is where the money leaves and `counter_account_id` where it arrives. Sequence `KB-` (one for all kinds).
- `banking_0002_statements`: `statement_lines(id, account_id, date, description, reference, amount (signed, + in), balance NULL, status 'new'|'categorized'|'matched'|'excluded', source_type NULL, source_id NULL, rule_id NULL, batch_id, created_at)`, `statement_batches(id, account_id, pasted_at, pasted_by, line_count, columns JSON)`. Index on `(account_id, date, amount)`; a duplicate is the same account, date, amount, and description (after trimming and folding spaces), flagged in the preview and skipped unless the user keeps it.
- `banking_0003_rules`: `bank_rules(id, name, position, account_id NULL (any account), direction 'in'|'out'|'any', match 'all'|'any', conditions JSON [{ field: 'description'|'reference'|'amount', op: 'contains'|'equals'|'starts'|'gt'|'lt'|'between', value, value2 }], counter_account_id, contact_id NULL, memo, auto_apply, active)`.
- `banking_0004_reconciliations`: `reconciliations(id, account_id, statement_date, statement_balance, done_at, done_by)`, `reconciled_items(reconciliation_id, source_type, source_id, amount)` (the amount on that account when it was cleared, to see a later change).
- In `sales` and `purchases`: `sales_0008_payment_fee` and `purchases_0006_payment_fee` add `fee` (≥ 0, default 0) and `fee_account_id NULL` to `payments_received` and `payments_made`.

## Postings

| Transaction | Debit | Credit |
|---|---|---|
| Uang masuk | Cash/bank account | Counter account (income, liability, other; not receivable/payable/cash/bank) |
| Uang keluar | Counter account (expense, asset, liability, other) | Cash/bank account |
| Transfer | Arriving account | Leaving account (both cash/bank, different) |
| Setoran modal | Cash/bank account | Equity account (suggested: Modal Pemilik) |
| Prive | Equity account (suggested: Prive) | Cash/bank account |
| Payment received with fee | Deposit account `amount − fee`; fee account `fee` | Receivable `amount` (allocations unchanged) |
| Payment made with fee | Payable `amount`; fee account `fee` | Payment account `amount + fee` |

The fee account defaults to the template's `6-10700` Beban Administrasi Bank (by code), else the user picks; it must be an active expense account. A fee is refused when it is not below the amount received.

## Rules

- A transaction posts at once (no drafts); version, lock date, books start, and one `write(...)` inside `posting(...)` as everywhere. The cash/bank account must be active and of type `cash` or `bank`; the counter account must be postable and allowed for the kind (above).
- Categorize: creates a money-in or money-out transaction (sign of the line) dated on the line's date, on the line's account, and links it (`categorized`). Uncategorize deletes that transaction (refused when its date is locked) and returns the line to `new`. Editing the created transaction from its own page keeps the link while the amount on the account still equals the line's.
- Match: links the line to a source (`matched`). Suggestions: same account, same signed amount, ±7 days, not matched to another line on the same account; ranked by date distance and by a reference or number found in the description. Unmatch only removes the link.
- Create from line: the payment form takes `?date=&account=&amount=&contact=&return=`; on save it goes to `return` with `&source=<type>:<id>` added, and the banking page matches the line. The payment form knows nothing of banking (`return` is a generic parameter); a contact is suggested when a contact's name appears in the description.
- Exclude: no posting, reversible (back to `new`). Deleting a pasted line is allowed only while it is `new` or `excluded`; deleting a whole batch only when none of its lines is categorized or matched.
- Rules run in `position` order, first match wins, on paste (rules with `auto_apply`) and on demand ("Terapkan aturan" on the new lines); a line categorized by a rule keeps `rule_id` and can be uncategorized like any other.
- Reconciliation: pick an account, a statement date (after the last reconciliation's), and the statement's closing balance; the list is every source with entries on the account dated on or before that date and not yet reconciled, with the ones matched to statement lines ticked already; the difference is the closing balance less the last reconciliation's balance less the ticked amounts; "Selesai" only at zero. A reconciled item whose amount on the account changed later shows as changed on the account page and in the reconciliation. Undo (admin): newest first, removes the reconciliation and its items, changes no entries.

## Screens

- **Kas & Bank** (`/app/banking`, group Kas & Bank in the sidebar): a card per active cash and bank account (books balance, the last pasted balance and its date when the statement has one, the count of new lines), with "Uang masuk", "Uang keluar", "Transfer", and "Tempel mutasi".
- Account page `/app/banking/:accountId`: tabs **Transaksi** (the account's entries with a running balance, every source linked), **Mutasi bank** (statement lines with tabs Baru, Dikategorikan, Dicocokkan, Dikecualikan; per line: Kategorikan, Cocokkan (suggestions first, then a search), Buat pembayaran, Kecualikan; select several new lines to categorize them to one account), **Rekonsiliasi** (history and "Rekonsiliasi baru").
- Transactions: list `/app/banking/transactions` (kind tabs, account, period, search), drawer (Detail, Jurnal, print), forms as sheets for the five kinds; print a voucher (`ledger/voucher-print.ts`): BUKTI KAS MASUK / BUKTI KAS KELUAR / BUKTI TRANSFER.
- **Aturan bank** (`/app/banking/rules`): list with up and down buttons, active switch; form with a conditions builder and the preview on existing lines.
- Payment forms (F3/F4): an optional "Biaya bank" amount and account, shown folded under the amount; the voucher and the drawer show it.
- Home: the "Langkah berikutnya" bank step links to `/app/banking`; a "Kas & bank" card with the total of cash and bank balances and the count of new statement lines.
- Palette: search transactions by number, reference, memo; actions for the five kinds. Shortcuts: `shift+N` uang masuk, `shift+K` uang keluar, `shift+F` transfer.

## Steps

- [x] S1 `banking` plugin: migration `banking_0001_transactions`, sequence `KB-`, pure postings (`bank-entries.ts`), `transactions.ts` (list, get, save, delete), RPC, API, tests for the five kinds (postings, account rules, refusals, version, lock, rollback, list); `USED` (contacts), `ACCOUNT_REFERENCES`, `SOURCE_NUMBER`, `sourceLink`, search.
- [x] S2 UI: Kas & Bank overview, account page with the Transaksi tab, transaction list, drawer, the five forms, voucher print, shortcuts, home card and the "Langkah berikutnya" link.
- [ ] S3 statement paste: pure parser (`statement-paste.ts`: column guessing, dates, Indonesian amounts, `CR`/`DB`, duplicates) with tests from several bank layouts; preview and commit (`statement_batches`, `statement_lines`); the Mutasi bank tab with status tabs; delete a line or a batch.
- [ ] S4 categorize (one line and several), uncategorize, exclude, include; tests (AC-F5-02).
- [ ] S5 bank fee on payments received and made: migrations, postings, forms, vouchers; tests (aging unchanged, the bank entry is `amount − fee` or `amount + fee`).
- [ ] S6 match: suggestions over ledger sources, match, unmatch, the transfer exception, broken matches shown as new; create from line (`return` on the payment forms); tests (a source is matched at most once per account; an edited or deleted source frees the line).
- [ ] S7 bank rules: migration, pure matcher (`rules.ts`), CRUD, order, auto-apply on paste, apply on demand, preview; tests (AC-F5-03, first match wins, inactive rules skipped).
- [ ] S8 reconciliation: migration, start, tick, finish at zero, undo newest first (admin), changed items; tests (AC-F5-04).
- [ ] Manual pass in the browser, desktop and 360 px; voucher print preview by the user.

## Acceptance criteria

- AC-F5-01 Pasting the same statement twice flags every line of the second paste as a duplicate, and nothing is added unless the user keeps them.
- AC-F5-02 Categorizing then uncategorizing a line leaves the books as before.
- AC-F5-03 A rule with conditions "keterangan contains 'BIAYA ADM' and amount < 0" categorizes matching lines to Beban Administrasi Bank, and only those.
- AC-F5-04 A finished reconciliation's cleared total equals the statement balance less the previous one; changing a reconciled transaction's amount on the account afterwards shows it as changed.
- AC-F5-05 A customer payment of 1.000.000 with a bank fee of 2.500 settles 1.000.000 of the invoice, puts 997.500 in the bank, and is suggested for a statement line of +997.500.
- AC-F5-06 A statement line saved through "Buat pembayaran diterima" ends matched to the new payment, and the account's balance moved once.
- AC-F5-07 One transfer between two of the business's accounts is matched by one line in each account's statement, and by no third line.

## Log

- 2026-11-19: refined with the user: auto-detected paste columns with a mapping in the preview; create payments from a line; simple bank rules and reconciliation inside F5; one line to one transaction (a transfer once per account); a bank fee on payments received and made; five transaction kinds with their own forms. Matching and reconciliation work on ledger sources, checked when read, so F3/F4 need no banking hooks. Steps S1 to S8.
- 2026-11-19: S1 done (736 tests). Plugin `banking` (`after: ledger, contacts`; it reads other plugins' sources only through the ledger, so it does not need `sales` or `purchases` before it; the fee migrations of S5 belong to those plugins). Migration `banking_0001_transactions` (`bank_transactions`, a check that the two accounts differ, sequence `KB-` labelled "Transaksi kas & bank"). `contract.ts` (`TRANSACTION_KINDS`, `KIND_LABELS`, `isIncoming`, `parseBankTransaction`, `BankAccountCard`, `BankingHit`), `bank-entries.ts` (pure `transactionEntries`: entry 0 is always the cash or bank account, entry 1 the counter account; the memo defaults to "<kind> <number>"), `transactions.ts` (`listTransactions` with `?kind=` and `account` on either side of a transfer, `getTransaction`, `saveTransaction`, `deleteTransaction`, `bankAccounts` (cash and bank accounts without sub-accounts, balance from every entry), `searchBanking`). Rules as built: the cash or bank side must be of type `cash` or `bank`; a transfer's other side too, and different; owner contribution and drawing need an equity account; money in and out refuse receivable, payable, cash, and bank counter accounts (with a message pointing to payments or to transfer); the contact is optional, any kind, active when newly chosen; the kind cannot change on edit; version, lock date, books start, and rollback of the row and its number on a posting refusal (posting's field is mapped to `accountId` or `counterAccountId`). RPC `bankingAccounts|bankingTransactions|bankingTransaction|bankingSaveTransaction|bankingDeleteTransaction|bankingSearch`; API `GET /api/banking/accounts`, `GET /api/banking/search?q=`, `GET|POST /api/bank-transactions`, `GET|PUT|DELETE /api/bank-transactions/:id`. Registered: `SOURCE_NUMBER`, `sourceLink` (`/app/banking/transactions?view=<id>`, built in S2), `ACCOUNT_REFERENCES`, contacts' `USED`, `SEQUENCE_LABELS`. Tests: `transactions.test.ts` (10).
- 2026-11-19: S2 done (739 tests). Pages: `/app/banking` (`BankingHome`: total, a card per cash or bank account with its balance and Masuk, Keluar, Transfer; inactive accounts only while they hold money; `?new=<kind>&account=<id>` opens a form), `/app/banking/:id` (`BankAccountPage`: header with the balance, a Transaksi tab that reuses the ledger's `AccountEntriesTab`, now exported; S3 adds the Mutasi bank tab), `/app/banking/transactions` (`TransactionList`: kind tabs, period, `?account=` on either side of a transfer with a signed amount, `?view=` drawer, `?new=<kind>` form). `TransactionDrawer` (Detail, Jurnal, Ubah opens the sheet, Cetak, Hapus), `TransactionSheet` (one sheet for the five kinds: labels per kind, the cash or bank picker, the counter picker filtered like the server (equity for owner kinds, no receivable, payable, cash, or bank for money in and out), the template's `3-10000`/`3-10100` suggested for owner kinds, an optional contact of any kind, number left empty for automatic; it calls `onSaved` or `onClose`, never both, because each changes the URL), `new-transaction.tsx` (`useNewTransaction`, `NewTransactionMenu`, `KIND_ICONS`). Print: `transaction-print.ts` (pure: BUKTI KAS MASUK for money in and owner contribution, BUKTI KAS KELUAR for money out and drawing, BUKTI TRANSFER with no party) and `app/transaction-print.ts`. Home: `BankingCards` (total and each account) below the payables cards; the "Langkah berikutnya" bank step links to `/app/banking`. `client.ts`: sidebar group Kas & Bank (Kas & Bank, Transaksi kas & bank), palette entries for the five kinds (`shift+N`, `shift+K`, `shift+F` link to `?new=`), palette search. The ledger's account entries table (`AccountEntriesTab`, also in the account drawer) now stacks on a phone: the date goes under the source and debit and credit become one signed Mutasi column. Checked in the browser on a scratch database: the overview, a money-out form saved from a card, the list with an account filter and a transfer's sign, the drawer, editing, the voucher print window, `shift+N`, the home card; at 360 px the overview, the list, the drawer, the form, and the account page do not scroll sideways (the list's row menu, which only had "Lihat", was removed to fit). Tests: `transaction-print.test.ts` (3).
