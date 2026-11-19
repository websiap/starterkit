# F5 Cash and bank

Goal: see every cash and bank account with its balance, record money movements that are not sales or purchases, bring in bank statements by pasting, and clear them by categorizing, matching, or applying rules.

Status: outline. Refine with the user before starting. Needs F4.

## Data (`banking` plugin)

- `banking_0001_transactions`: `bank_transactions(id, number, kind 'money_in'|'money_out'|'transfer'|'owner_contribution'|'owner_drawing', date, account_id, counter_account_id, to_account_id NULL, contact_id NULL, amount, currency_code, exchange_rate, reference, memo, version, ...)`.
- `banking_0002_statements`: `statement_lines(id, account_id, date, description, reference, amount (signed), balance NULL, status 'new'|'categorized'|'matched'|'excluded', source_type NULL, source_id NULL, rule_id NULL, imported_at, import_batch)`, unique hint on `(account_id, date, amount, description)` to flag duplicates on paste.
- `banking_0003_rules`: `bank_rules(id, name, order, applies_to_account_id NULL, direction 'in'|'out'|'any', match 'all'|'any', conditions JSON [{field: description|reference|amount, op: contains|equals|starts|gt|lt|between, value}], action 'categorize', account_id, contact_id NULL, memo, auto_apply, active)`.
- `banking_0004_reconciliations`: `reconciliations(id, account_id, statement_date, statement_balance, cleared_balance, done_at, done_by)`, `cleared_entries(reconciliation_id, entry_id)`.

## Rules

- Cash and bank accounts are ledger accounts of type `cash` or `bank`; this plugin adds screens and documents, not a second account list.
- Transfer: both accounts cash/bank, different; posts debit target, credit source.
- Statement paste: columns `tanggal, keterangan, referensi, debit/kredit` or `jumlah` (signed), optional `saldo`; date formats `DD/MM/YYYY`, `DD-MM-YYYY`, `YYYY-MM-DD`, and Indonesian month names; duplicates flagged in preview.
- Categorize a line: creates a `bank_transactions` row (money in/out) to the chosen account and links it. Match: links the line to an existing payment received, payment made, expense, receipt, or bank transaction with the same account and amount within ±7 days (suggestions ranked by amount, date, reference). Exclude: no posting, reversible.
- Rules run on paste (if `auto_apply`) or on demand, in `order`, first match wins; a rule's result can be undone (uncategorize).
- Reconciliation: pick a statement date and closing balance, tick entries until the difference is zero, finish; finished reconciliations can be undone only by the admin, latest first.

## Screens

- **Kas & Bank** (`/app/banking`): cards per account (books balance, statement balance from the latest pasted line, uncategorized count); account page with tabs **Transaksi** (entries), **Mutasi bank** (statement lines with status tabs and actions categorize / match / exclude, bulk categorize), **Rekonsiliasi**.
- Forms (sheets): money in, money out, transfer, owner contribution, owner drawing.
- **Aturan bank**: list ordered by drag, form with conditions builder, "test on existing lines" preview.
- Shortcuts: `shift+K` money out, `shift+N` money in, `shift+F` transfer.

## Steps

- [ ] S1 bank transactions (kinds, postings, RPC, tests), banking overview and account page.
- [ ] S2 statement paste import, duplicate detection, list.
- [ ] S3 categorize, exclude, uncategorize; tests.
- [ ] S4 matching suggestions and match; tests that a source is matched at most once.
- [ ] S5 bank rules (builder, order, auto-apply, test preview); tests.
- [ ] S6 reconciliation; tests.
- [ ] Manual pass in the browser, desktop and 360 px.

## Acceptance criteria

- AC-F5-01 Pasting the same statement twice flags every line of the second paste as a duplicate.
- AC-F5-02 Categorizing then uncategorizing a line leaves the books as before.
- AC-F5-03 A rule with conditions "keterangan contains 'BIAYA ADM' and amount < 0" categorizes matching lines to Beban Administrasi Bank, and only those.
- AC-F5-04 A finished reconciliation's cleared balance equals the statement balance; editing a cleared entry's amount warns that the reconciliation will be off.

## Log
