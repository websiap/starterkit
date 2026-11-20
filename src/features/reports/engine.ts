// What every statement reads from the ledger (F6): account balances over a set of period columns, and the earnings the
// balance sheet computes instead of closing entries. Runs inside the Durable Object.
import { ACCOUNT_TYPES } from '@/features/ledger/account-types'
import { fiscalYearStart, type Period } from './periods'

/** One account over the report's columns: debits minus credits moved within each column, and the balance at its end. */
export type AccountColumns = { movement: number[]; balance: number[] }

/** The fiscal start month of the books (1 when the books are not set up). */
export function fiscalStartMonth(sql: SqlStorage): number {
  return sql.exec<{ fiscal_start_month: number }>('SELECT fiscal_start_month FROM ledger_books WHERE id = 1').toArray()[0]?.fiscal_start_month ?? 1
}

/**
 * Per account with any entry up to the last column's end: the movement inside each column and the balance at each
 * column's end (the balance before a column starts is `balance - movement`). One query per column.
 */
export function balancesByAccount(sql: SqlStorage, columns: readonly Period[]): Map<number, AccountColumns> {
  const accounts = new Map<number, AccountColumns>()
  columns.forEach((column, index) => {
    const rows = sql.exec<{ account_id: number; movement: number; balance: number }>(`SELECT account_id,
        coalesce(sum(CASE WHEN date >= ? THEN debit - credit END), 0) AS movement, sum(debit - credit) AS balance
      FROM ledger_entries WHERE date <= ? GROUP BY account_id`, column.from, column.to).toArray()
    for (const row of rows) {
      let entry = accounts.get(row.account_id)
      if (!entry) {
        entry = { movement: columns.map(() => 0), balance: columns.map(() => 0) }
        accounts.set(row.account_id, entry)
      }
      entry.movement[index] = row.movement
      entry.balance[index] = row.balance
    }
  })
  return accounts
}

const PROFIT_TYPES = ACCOUNT_TYPES.filter((type) => type.root === 'income' || type.root === 'expense').map((type) => `'${type.key}'`).join(', ')

/** Net profit (income less expense) from `from` to `to`, with `from` null for everything up to `to`. Credits are positive. */
export function netProfit(sql: SqlStorage, from: string | null, to: string): number {
  const row = sql.exec<{ profit: number }>(`SELECT coalesce(sum(e.credit - e.debit), 0) AS profit FROM ledger_entries e
    JOIN accounts a ON a.id = e.account_id WHERE a.type IN (${PROFIT_TYPES}) AND e.date <= ? ${from === null ? '' : 'AND e.date >= ?'}`,
  ...(from === null ? [to] : [to, from])).one()
  return row.profit
}

/**
 * The two equity lines a balance sheet at `date` computes (credits positive). Laba Ditahan: the balance of the
 * retained earnings account plus the net profit of every fiscal year before the one holding `date`. Laba Tahun
 * Berjalan: the net profit from that year's start to `date`. There are no closing entries, so a correction to a past
 * year reaches both at once.
 */
export function earnings(sql: SqlStorage, date: string, startMonth: number): { yearStart: string; retained: number; /** The part of `retained` that comes from the profit of earlier years. */ prior: number; current: number } {
  const yearStart = fiscalYearStart(date, startMonth)
  const account = sql.exec<{ balance: number }>(`SELECT coalesce(sum(e.credit - e.debit), 0) AS balance FROM ledger_entries e
    JOIN accounts a ON a.id = e.account_id WHERE a.system_key = 'retained_earnings' AND e.date <= ?`, date).one().balance
  const before = sql.exec<{ profit: number }>(`SELECT coalesce(sum(e.credit - e.debit), 0) AS profit FROM ledger_entries e
    JOIN accounts a ON a.id = e.account_id WHERE a.type IN (${PROFIT_TYPES}) AND e.date < ?`, yearStart).one().profit
  return { yearStart, retained: account + before, prior: before, current: netProfit(sql, yearStart, date) }
}
