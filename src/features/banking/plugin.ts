import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import { posting } from '@/features/ledger/posting'
import * as rules from './bank-rules'
import * as categorize from './categorize'
import type { BankRuleInput, BankTransactionInput, ReconcileInput } from './contract'
import * as match from './match'
import * as reconciliation from './reconciliation'
import type { StatementRecord } from './statement-paste'
import * as statements from './statements'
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
    {
      // Pasted bank statements (F5 S3). A batch is one paste; its lines are stored oldest first. `amount` is signed (+ in,
      // − out). `description_key` (lower case, spaces folded) finds a line pasted twice. `source_type`/`source_id` link a
      // categorized or matched line to the ledger source it stands for (S4, S6); `rule_id` the rule that categorized it (S7).
      name: 'banking_0002_statements',
      sql: `CREATE TABLE statement_batches (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id INTEGER NOT NULL REFERENCES accounts(id),
    line_count INTEGER NOT NULL CHECK (line_count > 0),
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT ${NOW}
  );
  CREATE TABLE statement_lines (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id INTEGER NOT NULL REFERENCES accounts(id),
    batch_id INTEGER NOT NULL REFERENCES statement_batches(id),
    date TEXT NOT NULL ${DATE('date')},
    description TEXT NOT NULL CHECK (length(description) BETWEEN 1 AND 500),
    description_key TEXT NOT NULL,
    reference TEXT NOT NULL DEFAULT '' CHECK (length(reference) <= 100),
    amount INTEGER NOT NULL CHECK (amount != 0),
    balance INTEGER,
    status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'categorized', 'matched', 'excluded')),
    source_type TEXT,
    source_id INTEGER,
    rule_id INTEGER,
    created_at TEXT NOT NULL DEFAULT ${NOW},
    CHECK ((status IN ('categorized', 'matched')) = (source_type IS NOT NULL AND source_id IS NOT NULL))
  );
  CREATE INDEX statement_lines_account ON statement_lines(account_id, status, date);
  CREATE INDEX statement_lines_same ON statement_lines(account_id, date, amount);
  CREATE INDEX statement_lines_batch ON statement_lines(batch_id);
  CREATE INDEX statement_lines_source ON statement_lines(source_type, source_id) WHERE source_type IS NOT NULL;`,
    },
    {
      // Bank rules (F5 S7): conditions on a statement line (kept as JSON, read by rules.ts) and the account the rule
      // categorizes it to. `position` is the order they run in; the first rule that fits a line wins. `account_id` null reads
      // every account's statement. A rule only categorizes (it never matches a line to a document).
      name: 'banking_0003_rules',
      sql: `CREATE TABLE bank_rules (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
    position INTEGER NOT NULL,
    account_id INTEGER REFERENCES accounts(id),
    direction TEXT NOT NULL CHECK (direction IN ('in', 'out', 'any')),
    match TEXT NOT NULL CHECK (match IN ('all', 'any')),
    conditions TEXT NOT NULL CHECK (json_valid(conditions)),
    counter_account_id INTEGER NOT NULL REFERENCES accounts(id),
    contact_id INTEGER REFERENCES contacts(id),
    memo TEXT NOT NULL DEFAULT '' CHECK (length(memo) <= 500),
    auto_apply INTEGER NOT NULL DEFAULT 0 CHECK (auto_apply IN (0, 1)),
    active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT ${NOW}
  );
  CREATE INDEX bank_rules_position ON bank_rules(position);`,
    },
    {
      // Reconciliations (F5 S8): a finished comparison of one account's books with its statement up to a date. Nothing is
      // stored until it is finished (the ticking is the form's). `reconciled_items.amount` is the source's total on the
      // account up to `statement_date` when it was cleared, to see a later change; `number`, `date`, and `memo` are what
      // it looked like then, so an item whose source was deleted since can still be shown. `previous_balance` is the balance of the
      // reconciliation before it (0 for the first).
      name: 'banking_0004_reconciliations',
      sql: `CREATE TABLE reconciliations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id INTEGER NOT NULL REFERENCES accounts(id),
    statement_date TEXT NOT NULL ${DATE('statement_date')},
    statement_balance INTEGER NOT NULL,
    previous_balance INTEGER NOT NULL,
    done_at TEXT NOT NULL DEFAULT ${NOW},
    done_by INTEGER REFERENCES users(id) ON DELETE SET NULL
  );
  CREATE INDEX reconciliations_account ON reconciliations(account_id, statement_date);
  CREATE TABLE reconciled_items (
    reconciliation_id INTEGER NOT NULL REFERENCES reconciliations(id) ON DELETE CASCADE,
    source_type TEXT NOT NULL,
    source_id INTEGER NOT NULL,
    amount INTEGER NOT NULL,
    number TEXT,
    date TEXT NOT NULL,
    memo TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (reconciliation_id, source_type, source_id)
  );
  CREATE INDEX reconciled_items_source ON reconciled_items(source_type, source_id);`,
    },
  ],
  rpc: {
    bankingAccounts: read(({ sql }: RpcContext) => transactions.bankAccounts(sql)),
    bankingTransactions: read(({ sql }: RpcContext, search: string, accountId: number | null) => transactions.listTransactions(sql, search, accountId)),
    bankingTransaction: read(({ sql }: RpcContext, id: number) => transactions.getTransaction(sql, id)),
    bankingSaveTransaction: write(({ sql, storage }: RpcContext, userId: number, input: BankTransactionInput, id?: number) => posting(storage, () => transactions.saveTransaction(sql, userId, input, id))),
    bankingDeleteTransaction: write(({ sql, storage }: RpcContext, id: number) => posting(storage, () => transactions.deleteTransaction(sql, id))),
    bankingSearch: read(({ sql }: RpcContext, query: string) => transactions.searchBanking(sql, query)),
    bankingStatementLines: read(({ sql }: RpcContext, accountId: number, search: string) => statements.listStatementLines(sql, accountId, search)),
    bankingStatementSummary: read(({ sql }: RpcContext, accountId: number) => statements.statementSummary(sql, accountId)),
    bankingPreviewStatement: read(({ sql }: RpcContext, accountId: number, records: StatementRecord[]) => statements.previewStatement(sql, accountId, records)),
    bankingCommitStatement: write(({ storage }: RpcContext, userId: number, accountId: number, records: StatementRecord[]) => statements.commitStatement(storage, userId, accountId, records)),
    bankingDeleteStatementLine: write(({ sql }: RpcContext, id: number) => statements.deleteStatementLine(sql, id)),
    bankingDeleteStatementBatch: write(({ sql }: RpcContext, batchId: number) => statements.deleteStatementBatch(sql, batchId)),
    bankingCategorizeLines: write(({ sql, storage }: RpcContext, userId: number, input: categorize.CategorizeInput) => posting(storage, () => categorize.categorizeLines(sql, userId, input))),
    bankingUncategorizeLine: write(({ sql, storage }: RpcContext, id: number) => posting(storage, () => categorize.uncategorizeLine(sql, id))),
    bankingExcludeLines: write(({ sql, storage }: RpcContext, lineIds: number[]) => posting(storage, () => categorize.excludeLines(sql, lineIds))),
    // A missing line throws LedgerError; `posting` turns it into a refusal (it writes nothing here).
    bankingMatchCandidates: read(({ storage, sql }: RpcContext, lineId: number, query: string) => posting(storage, () => match.matchCandidates(sql, lineId, query))),
    bankingMatchLine: write(({ sql, storage }: RpcContext, lineId: number, sourceType: string, sourceId: number) => posting(storage, () => match.matchLine(sql, lineId, sourceType, sourceId))),
    bankingUnmatchLine: write(({ sql, storage }: RpcContext, lineId: number) => posting(storage, () => match.unmatchLine(sql, lineId))),
    bankingRules: read(({ sql }: RpcContext) => ({ items: rules.listRules(sql) })),
    bankingSaveRule: write(({ sql, storage }: RpcContext, input: BankRuleInput, id?: number) => posting(storage, () => rules.saveRule(sql, input, id))),
    bankingDeleteRule: write(({ sql, storage }: RpcContext, id: number) => posting(storage, () => rules.deleteRule(sql, id))),
    bankingMoveRule: write(({ sql, storage }: RpcContext, id: number, direction: 'up' | 'down') => posting(storage, () => rules.moveRule(sql, id, direction))),
    bankingSetRuleActive: write(({ sql, storage }: RpcContext, id: number, active: boolean) => posting(storage, () => rules.setRuleActive(sql, id, active))),
    bankingPreviewRule: read(({ sql }: RpcContext, input: Pick<BankRuleInput, 'accountId' | 'direction' | 'match' | 'conditions'>) => rules.previewRule(sql, input)),
    bankingApplyRules: write(({ storage }: RpcContext, userId: number, accountId: number) => posting(storage, () => rules.applyRules(storage, userId, { accountId }, false))),
    bankingReconcilePlan: read(({ storage, sql }: RpcContext, accountId: number, date: string) => posting(storage, () => reconciliation.reconcilePlan(sql, accountId, date))),
    bankingReconciliations: read(({ sql }: RpcContext, accountId: number) => ({ items: reconciliation.listReconciliations(sql, accountId) })),
    bankingReconciliation: read(({ sql }: RpcContext, id: number) => reconciliation.getReconciliation(sql, id)),
    bankingFinishReconciliation: write(({ sql, storage }: RpcContext, userId: number, input: ReconcileInput) => posting(storage, () => reconciliation.finishReconciliation(sql, userId, input))),
    bankingUndoReconciliation: write(({ sql, storage }: RpcContext, id: number) => posting(storage, () => reconciliation.undoReconciliation(sql, id))),
    bankingIncludeLine: write(({ sql, storage }: RpcContext, id: number) => posting(storage, () => categorize.includeLine(sql, id))),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
