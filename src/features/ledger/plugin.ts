import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import type { AccountImportRecord, AccountInput, AccountUpdate, SetupInput } from './contract'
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
    ledgerDeleteAccount: write(({ sql }: RpcContext, id: number) => ledger.deleteAccount(sql, id)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
