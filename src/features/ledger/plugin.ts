import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import type { AccountImportRecord, AccountInput, AccountUpdate, BooksUpdate, JournalInput, LedgerFilter, LockInput, OpeningInput, ReportPeriod, SetupInput } from './contract'
import { listSequences, updateSequence } from './numbering'
import type { LogoInput } from './profile'
import * as profile from './profile-server'
import { posting } from './posting'
import type { SequenceInput } from './sequences'
import * as ledger from './server'

const NOW = `(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`
const DATE = (column: string) => `CHECK (${column} GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]')`

const plugin = definePlugin({
  name: 'ledger',
  after: ['auth'],
  migrations: [
    {
      // The books' fixed facts, the currencies (ISO 4217 minor units), the chart of accounts, and number sequences.
      name: 'ledger_0001_books',
      sql: `CREATE TABLE currencies (
    code TEXT PRIMARY KEY CHECK (length(code) = 3),
    name TEXT NOT NULL,
    symbol TEXT NOT NULL,
    precision INTEGER NOT NULL CHECK (precision BETWEEN 0 AND 4),
    active INTEGER NOT NULL DEFAULT 0 CHECK (active IN (0, 1))
  );
  INSERT INTO currencies (code, name, symbol, precision) VALUES
    ('IDR', 'Rupiah Indonesia', 'Rp', 0),
    ('USD', 'Dolar Amerika Serikat', 'US$', 2),
    ('SGD', 'Dolar Singapura', 'S$', 2),
    ('MYR', 'Ringgit Malaysia', 'RM', 2),
    ('EUR', 'Euro', '€', 2),
    ('JPY', 'Yen Jepang', '¥', 0),
    ('CNY', 'Yuan Tiongkok', 'CN¥', 2),
    ('AUD', 'Dolar Australia', 'A$', 2),
    ('GBP', 'Pound Sterling', '£', 2),
    ('SAR', 'Riyal Saudi', 'SAR', 2);
  CREATE TABLE ledger_books (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    base_currency TEXT NOT NULL REFERENCES currencies(code),
    books_start_date TEXT NOT NULL ${DATE('books_start_date')},
    fiscal_start_month INTEGER NOT NULL DEFAULT 1 CHECK (fiscal_start_month BETWEEN 1 AND 12),
    timezone TEXT NOT NULL DEFAULT 'Asia/Jakarta',
    lock_date TEXT ${DATE('lock_date')},
    lock_changed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    lock_changed_at TEXT,
    setup_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    setup_at TEXT NOT NULL DEFAULT ${NOW}
  );
  CREATE TABLE accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE COLLATE NOCASE CHECK (length(code) BETWEEN 1 AND 20),
    name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
    type TEXT NOT NULL,
    parent_id INTEGER REFERENCES accounts(id),
    currency_code TEXT REFERENCES currencies(code),
    description TEXT NOT NULL DEFAULT '' CHECK (length(description) <= 500),
    active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
    system_key TEXT UNIQUE,
    created_at TEXT NOT NULL DEFAULT ${NOW},
    updated_at TEXT NOT NULL DEFAULT ${NOW},
    version INTEGER NOT NULL DEFAULT 1
  );
  CREATE INDEX accounts_parent ON accounts(parent_id);
  CREATE TABLE sequences (
    doc_type TEXT PRIMARY KEY,
    prefix TEXT NOT NULL CHECK (length(prefix) <= 10),
    next_number INTEGER NOT NULL CHECK (next_number >= 1),
    padding INTEGER NOT NULL CHECK (padding BETWEEN 1 AND 10)
  );
  INSERT INTO sequences (doc_type, prefix, next_number, padding) VALUES ('journal', 'JU-', 1, 5);`,
    },
    {
      // Every debit and credit of the books (ADR 0002), written only by posting.ts. debit/credit are in the base
      // currency, fx_* in the source's. contact_id and item_id get their tables in F2 and F7.
      name: 'ledger_0002_entries',
      sql: `CREATE TABLE ledger_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source_type TEXT NOT NULL,
    source_id INTEGER NOT NULL,
    line_no INTEGER NOT NULL,
    date TEXT NOT NULL ${DATE('date')},
    account_id INTEGER NOT NULL REFERENCES accounts(id),
    contact_id INTEGER,
    item_id INTEGER,
    quantity INTEGER,
    debit INTEGER NOT NULL DEFAULT 0,
    credit INTEGER NOT NULL DEFAULT 0,
    fx_debit INTEGER NOT NULL DEFAULT 0,
    fx_credit INTEGER NOT NULL DEFAULT 0,
    currency_code TEXT NOT NULL REFERENCES currencies(code),
    exchange_rate TEXT NOT NULL,
    memo TEXT NOT NULL DEFAULT '',
    CHECK (debit >= 0 AND credit >= 0 AND (debit = 0 OR credit = 0)),
    CHECK (fx_debit >= 0 AND fx_credit >= 0 AND (fx_debit = 0 OR fx_credit = 0)),
    UNIQUE (source_type, source_id, line_no)
  );
  CREATE INDEX ledger_entries_account ON ledger_entries(account_id, date);
  CREATE INDEX ledger_entries_contact ON ledger_entries(contact_id, date);
  CREATE INDEX ledger_entries_date ON ledger_entries(date);`,
    },
    {
      // Manual journals and the opening balance journal (kind 'opening', one per books). total is the debit total in
      // the journal's currency. A draft has lines and no entries.
      name: 'ledger_0003_journals',
      sql: `CREATE TABLE journals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    number TEXT NOT NULL UNIQUE COLLATE NOCASE CHECK (length(number) BETWEEN 1 AND 30),
    kind TEXT NOT NULL DEFAULT 'manual' CHECK (kind IN ('manual', 'opening')),
    date TEXT NOT NULL ${DATE('date')},
    reference TEXT NOT NULL DEFAULT '' CHECK (length(reference) <= 100),
    memo TEXT NOT NULL DEFAULT '' CHECK (length(memo) <= 1000),
    currency_code TEXT NOT NULL REFERENCES currencies(code),
    exchange_rate TEXT NOT NULL DEFAULT '1',
    status TEXT NOT NULL CHECK (status IN ('draft', 'posted')),
    total INTEGER NOT NULL DEFAULT 0,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT ${NOW},
    updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    updated_at TEXT NOT NULL DEFAULT ${NOW},
    version INTEGER NOT NULL DEFAULT 1
  );
  CREATE UNIQUE INDEX journals_opening ON journals(kind) WHERE kind = 'opening';
  CREATE INDEX journals_date ON journals(date);
  CREATE TABLE journal_lines (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    journal_id INTEGER NOT NULL REFERENCES journals(id) ON DELETE CASCADE,
    line_no INTEGER NOT NULL,
    account_id INTEGER NOT NULL REFERENCES accounts(id),
    contact_id INTEGER,
    debit INTEGER NOT NULL DEFAULT 0,
    credit INTEGER NOT NULL DEFAULT 0,
    memo TEXT NOT NULL DEFAULT '' CHECK (length(memo) <= 500),
    CHECK (debit >= 0 AND credit >= 0 AND (debit = 0 OR credit = 0)),
    UNIQUE (journal_id, line_no)
  );
  CREATE INDEX journal_lines_account ON journal_lines(account_id);`,
    },
    {
      // Every change of the lock date, with who, when, and (when it moved earlier) why.
      name: 'ledger_0004_lock_history',
      sql: `CREATE TABLE lock_changes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    old_date TEXT ${DATE('old_date')},
    new_date TEXT ${DATE('new_date')},
    changed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    changed_at TEXT NOT NULL DEFAULT ${NOW},
    reason TEXT NOT NULL DEFAULT '' CHECK (length(reason) <= 500)
  );`,
    },
    {
      // The business logo printed on documents: one small image as a data URL (validated in profile.ts).
      name: 'ledger_0005_logo',
      sql: `CREATE TABLE business_logo (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    data_url TEXT NOT NULL CHECK (length(data_url) <= 150000),
    updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    updated_at TEXT NOT NULL DEFAULT ${NOW}
  );`,
    },
    {
      // When a source's entries were last written (F6 S6, recent activity): set by postEntries, the only writer. Rows
      // from before this column are filled by `reports_0001_posted_at_backfill`, which runs once every source table exists.
      name: 'ledger_0006_posted_at',
      sql: `ALTER TABLE ledger_entries ADD COLUMN posted_at TEXT;
  CREATE INDEX ledger_entries_posted ON ledger_entries(posted_at);`,
    },
  ],
  rpc: {
    ledgerBooks: read(({ sql }: RpcContext) => ledger.booksState(sql)),
    ledgerSetup: write(({ sql }: RpcContext, userId: number, input: SetupInput) => ledger.setupBooks(sql, userId, input)),
    ledgerAccounts: read(({ sql }: RpcContext) => ledger.listAccounts(sql)),
    ledgerAccount: read(({ sql }: RpcContext, id: number) => ledger.getAccount(sql, id)),
    ledgerAccountEntries: read(({ sql }: RpcContext, id: number, query: Parameters<typeof ledger.accountEntries>[2]) => ledger.accountEntries(sql, id, query)),
    ledgerCreateAccount: write(({ sql }: RpcContext, input: AccountInput) => ledger.createAccount(sql, input)),
    ledgerUpdateAccount: write(({ sql }: RpcContext, id: number, input: AccountUpdate) => ledger.updateAccount(sql, id, input)),
    ledgerSetAccountActive: write(({ sql }: RpcContext, id: number, active: boolean, confirmed: boolean) => ledger.setAccountActive(sql, id, active, confirmed)),
    ledgerPreviewAccountsImport: read(({ sql }: RpcContext, records: AccountImportRecord[]) => ledger.previewAccountsImport(sql, records)),
    ledgerCommitAccountsImport: write(({ storage }: RpcContext, records: AccountImportRecord[]) => ledger.commitAccountsImport(storage, records)),
    ledgerJournals: read(({ sql }: RpcContext, search: string) => ledger.listJournals(sql, search)),
    ledgerJournal: read(({ sql }: RpcContext, id: number) => ledger.getJournal(sql, id)),
    ledgerSaveJournal: write(({ sql, storage }: RpcContext, userId: number, input: JournalInput, id?: number) => posting(storage, () => ledger.saveJournal(sql, userId, input, id))),
    ledgerDeleteJournal: write(({ sql, storage }: RpcContext, id: number) => posting(storage, () => ledger.deleteJournal(sql, id))),
    ledgerSourceEntries: read(({ sql }: RpcContext, type: string, id: number) => ledger.sourceEntries(sql, type, id)),
    ledgerOpeningBalances: read(({ sql }: RpcContext) => ledger.openingBalances(sql)),
    ledgerSaveOpeningBalances: write(({ sql, storage }: RpcContext, userId: number, input: OpeningInput) => posting(storage, () => ledger.saveOpeningBalances(sql, userId, input))),
    ledgerLockState: read(({ sql }: RpcContext) => ledger.lockState(sql)),
    ledgerSetLockDate: write(({ sql }: RpcContext, userId: number, input: LockInput, today: string) => ledger.setLockDate(sql, userId, input, today)),
    ledgerTrialBalance: read(({ sql }: RpcContext, period: ReportPeriod, zero: boolean) => ledger.trialBalance(sql, period, zero)),
    ledgerGeneralLedger: read(({ sql }: RpcContext, period: ReportPeriod, filter: LedgerFilter) => ledger.generalLedger(sql, period, filter)),
    ledgerJournalReport: read(({ sql }: RpcContext, period: ReportPeriod) => ledger.journalReport(sql, period)),
    ledgerUpdateBooks: write(({ sql }: RpcContext, input: BooksUpdate) => ledger.updateBooks(sql, input)),
    ledgerSequences: read(({ sql }: RpcContext) => listSequences(sql)),
    ledgerUpdateSequence: write(({ sql }: RpcContext, docType: string, input: SequenceInput) => updateSequence(sql, docType, input)),
    ledgerProfile: read(({ sql }: RpcContext) => profile.businessProfile(sql)),
    ledgerSetLogo: write(({ sql }: RpcContext, userId: number, input: LogoInput) => profile.setLogo(sql, userId, input)),
    ledgerSearch: read(({ sql }: RpcContext, query: string) => ledger.searchLedger(sql, query)),
    ledgerDeleteAccount: write(({ sql }: RpcContext, id: number) => ledger.deleteAccount(sql, id)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
