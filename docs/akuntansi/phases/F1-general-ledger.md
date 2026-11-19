# F1 General ledger

Goal: an accountant can keep complete books with manual journals alone: manage the chart of accounts, enter opening balances, post journals, lock a period, and read the journal, general ledger, and trial balance, with drill-down from a balance to its journal.

Status: done (2026-11-19).

## Data (`ledger` plugin)

- `ledger_0002_entries`: `ledger_entries` as in ADR 0002, `CHECK (debit >= 0 AND credit >= 0 AND (debit = 0 OR credit = 0))` and the same for `fx_*`; foreign keys to `accounts`; indexes `(account_id, date)`, `(contact_id, date)` (nullable until F2), `(source_type, source_id)`, `(date)`.
- `ledger_0003_journals`: `journals(id, number UNIQUE, date, reference, memo, currency_code, exchange_rate, status 'draft'|'posted', total, created_by, created_at, updated_by, updated_at, version)` and `journal_lines(id, journal_id, line_no, account_id, contact_id, debit, credit, memo)`. Opening balances are a journal with `kind = 'opening'` (one per books, dated on the books start date).
- `ledger_0004_lock_history`: `lock_changes(id, old_date, new_date, changed_by, changed_at, reason)`.

## Rules

- Posting (`ledger/posting.ts`): `postEntries(sql, { type, id, date, currency, rate }, entries)` checks R-LEDGER-2/3/5, books start date, converts with `money.ts`, replaces the source's rows. `unpostEntries`. Both throw a typed `LedgerError` with an Indonesian message and optional `field`. A write method that posts runs its body in `posting(storage, () => ...)`: one `transactionSync`, so a refusal rolls back the document too, and the LedgerError comes back as `{ error, field, status }`. Lines of zero are not stored; a source's line numbers are the caller's (1-based index).
- Accounts: code unique (format free, default template uses `1-10001`); name unique within its parent; parent must have the same root type; an account with entries cannot change root type, cannot be deleted (only deactivated); a system account cannot be deleted, deactivated, or change type; a header account (has children) cannot receive entries; deactivating an account with a non-zero balance asks for confirmation.
- Journals: at least two lines to post (a draft may have one); each line debit xor credit; total debit = total credit; draft can be unbalanced (saved with a warning), posted cannot. Receivable/payable lines need a contact (enforced from F2; before F2 those accounts are hidden from the journal picker).
- Opening balances: a screen with every account and a debit/credit column (plus contact rows for receivable and payable from F2, and items from F7). The difference is posted to `opening_equity` and shown live. Saving re-posts the opening journal.
- Lock date: admin only; moving it earlier (unlocking) asks for a reason. Stored in `lock_changes`.
- Sequences: journal numbers `JU-00001` by default.

## RPC (prefix `ledger`)

`ledgerAccounts(list)`, `ledgerAccount(id)` (with balance), `ledgerAccountEntries(id, { from, to, page, size })` (drawer, running balance), `ledgerCreateAccount`, `ledgerUpdateAccount`, `ledgerSetAccountActive(id, active, confirmed)` (409 with `confirm` for a balance), `ledgerDeleteAccount`, `ledgerPreviewAccountsImport`, `ledgerCommitAccountsImport`, `ledgerJournals(list)`, `ledgerJournal(id)`, `ledgerSaveJournal` (create or update, draft or posted), `ledgerDeleteJournal`, `ledgerOpeningBalances`, `ledgerSaveOpeningBalances`, `ledgerSetLockDate`, `ledgerSourceEntries(source)` (for every drawer's "Jurnal" tab), `ledgerJournalReport`, `ledgerGeneralLedger`, `ledgerTrialBalance`, `ledgerSearch(query)` (command palette), `ledgerUpdateBooks` (admin: base currency and start date only while nothing is recorded; fiscal month and time zone always; screen `/admin/books`).

## Screens

- **Akuntansi → Daftar akun** (`/app/accounts`): tree table grouped by root type (Aset, Liabilitas, Ekuitas, Pendapatan, Beban) with code, name, type, balance; filter by type and active; actions: new, edit (sheet), deactivate, import (paste), copy. Drawer: account details, balance, and its entries (paginated, period filter), each entry opening its source.
- **Akuntansi → Jurnal umum** (`/app/journals`): list (number, date, reference, memo, total, status); form page with the line editor (account combobox with quick-create, contact, debit, credit, memo), running totals and the difference highlighted; actions per U-3; paste lines from a sheet; drawer with lines and entries; duplicate; print.
- **Akuntansi → Saldo awal** (`/app/opening-balances`): the opening balance screen above, with paste import of `code, debit, credit`.
- **Pengelolaan → Tanggal kunci** (`/admin/lock-date`): current lock date, change form, history. A date after today is refused.
- **Laporan → Jurnal**, **Buku besar**, **Neraca saldo**: period picker; general ledger by account with opening balance, entries, running balance, closing balance; trial balance with debit/credit columns and totals; every amount drills down (trial balance → general ledger for that account and period → source drawer).
- Command palette: accounts by code or name, journals by number.

## Steps

- [x] S0 (`main` first) sidebar groups: nav entries get an optional `group` (label) so a project can show Penjualan, Pembelian, Kas & Bank, Akuntansi, Barang, Laporan as separate sidebar groups; entries without one stay under "Menu"; combined areas keep "Pengelolaan" for admin entries. Pure function changes in `src/ui/pages.ts` (`navGroups`) with tests in `tests/plugins.test.ts`, SPEC/README notes, `check-branches`, ask before pushing, then `sync-main` here.
- [x] S1 `ledger_0002_entries`, `posting.ts` with unit tests (balanced, unbalanced, inactive account, header account, locked, before start, conversion with rate `'1'`, rounding).
- [x] S2 accounts RPC + tests (rules above), accounts page, drawer, sheet form.
- [x] S3 accounts paste import (`code, name, type, parent code, description`), type names accepted in Indonesian and as keys.
- [x] S4 journals (`ledger_0003`): RPC + tests (draft, post, edit posted re-posts, delete unposts, version conflict, lock), list, form, drawer, print.
- [x] S5 opening balances + tests (difference to opening equity, re-save replaces).
- [x] S6 lock date (`ledger_0004`) + tests (every write path refuses locked dates: create, edit from or to a locked date, delete).
- [x] S7 reports: journal, general ledger, trial balance + tests (totals equal; drill-down sums equal).
- [x] S8 base currency change refused once entries exist (AC-F0-06); `ledgerSearch`; sidebar and shortcuts (`shift+J` new journal).
- [x] Manual pass in the browser, desktop and 360 px (the tool's narrowest viewport was 500 px; layouts checked for no page overflow).

## Acceptance criteria

- AC-F1-01 An unbalanced posted journal is refused with nothing written; a draft is accepted and has no entries.
- AC-F1-02 Editing a posted journal replaces its entries; the trial balance before and after differs exactly by the change.
- AC-F1-03 Deleting a posted journal removes its entries; deleting a locked one is refused.
- AC-F1-04 An account with entries cannot be deleted or change root type; a system account cannot be deactivated.
- AC-F1-05 Opening balances that do not balance put the difference on Ekuitas Saldo Awal; the trial balance balances.
- AC-F1-06 The general ledger's closing balance for an account equals its balance in the trial balance for the same date.
- AC-F1-07 Pasting 500 accounts commits all or none; a duplicate code in row 300 shows an error on that cell and commits nothing.
- AC-F1-08 Two saves of the same journal with the same version: the second gets 409.

## Log
