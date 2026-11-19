import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import { posting } from '@/features/ledger/posting'
import type { BankTransactionInput } from './contract'
import * as transactions from './transactions'

const NOW = `(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`
const DATE = (column: string) => `CHECK (${column} GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]')`

const plugin = definePlugin({
  name: 'banking',
  after: ['ledger', 'contacts'],
  migrations: [
    {
      // Cash and bank transactions (F5 S1): money in, money out, a transfer, an owner's contribution or drawing. Posted at
      // once. `account_id` is the cash or bank account (where a transfer leaves); `counter_account_id` the other side
      // (where a transfer arrives). One number sequence for all kinds.
      name: 'banking_0001_transactions',
      sql: `CREATE TABLE bank_transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    number TEXT NOT NULL UNIQUE CHECK (length(number) BETWEEN 1 AND 30),
    kind TEXT NOT NULL CHECK (kind IN ('money_in', 'money_out', 'transfer', 'owner_contribution', 'owner_drawing')),
    date TEXT NOT NULL ${DATE('date')},
    account_id INTEGER NOT NULL REFERENCES accounts(id),
    counter_account_id INTEGER NOT NULL REFERENCES accounts(id),
    contact_id INTEGER REFERENCES contacts(id),
    amount INTEGER NOT NULL CHECK (amount > 0),
    currency_code TEXT NOT NULL REFERENCES currencies(code),
    exchange_rate TEXT NOT NULL DEFAULT '1',
    reference TEXT NOT NULL DEFAULT '' CHECK (length(reference) <= 100),
    memo TEXT NOT NULL DEFAULT '' CHECK (length(memo) <= 500),
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT ${NOW},
    updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    updated_at TEXT NOT NULL DEFAULT ${NOW},
    version INTEGER NOT NULL DEFAULT 1,
    CHECK (counter_account_id != account_id)
  );
  CREATE INDEX bank_transactions_account ON bank_transactions(account_id, date);
  CREATE INDEX bank_transactions_counter ON bank_transactions(counter_account_id, date);
  CREATE INDEX bank_transactions_date ON bank_transactions(date);
  INSERT INTO sequences (doc_type, prefix, next_number, padding) VALUES ('bank_transaction', 'KB-', 1, 5);`,
    },
  ],
  rpc: {
    bankingAccounts: read(({ sql }: RpcContext) => transactions.bankAccounts(sql)),
    bankingTransactions: read(({ sql }: RpcContext, search: string, accountId: number | null) => transactions.listTransactions(sql, search, accountId)),
    bankingTransaction: read(({ sql }: RpcContext, id: number) => transactions.getTransaction(sql, id)),
    bankingSaveTransaction: write(({ sql, storage }: RpcContext, userId: number, input: BankTransactionInput, id?: number) => posting(storage, () => transactions.saveTransaction(sql, userId, input, id))),
    bankingDeleteTransaction: write(({ sql, storage }: RpcContext, id: number) => posting(storage, () => transactions.deleteTransaction(sql, id))),
    bankingSearch: read(({ sql }: RpcContext, query: string) => transactions.searchBanking(sql, query)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
