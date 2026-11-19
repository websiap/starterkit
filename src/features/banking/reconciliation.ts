// Reconciling a cash or bank account with its statement. Runs inside the Db Durable Object. The ledger is the only source
// of what the account holds: every source (payment, expense, bank transaction, manual journal, the opening balance...)
// with entries on the account is one item, its amount the total it posts there up to the statement date. The person ticks
// what appears on the statement; a reconciliation is finished only when the ticked items explain the change in the
// statement's balance since the last one exactly. Nothing is written until it is finished, and it changes no entries.
import { NOT_SET_UP, isDate, showDate } from '@/features/ledger/contract'
import { LedgerError } from '@/features/ledger/posting'
import { getBooks, SOURCE_NUMBER } from '@/features/ledger/server'
import { formatNumber } from '@/ui/number'
import { todayIn } from '@/ui/period'
import type { ReconcileInput, ReconcileItem, ReconcilePlan, ReconciliationDetail, ReconciliationItem, ReconciliationRow } from './contract'

const missing = () => new LedgerError('Rekonsiliasi tidak ditemukan.', undefined, 404)

const decimalsOf = (sql: SqlStorage, currency: string) => sql.exec<{ precision: number }>('SELECT precision FROM currencies WHERE code = ?', currency).toArray()[0]?.precision ?? 0

function bankAccount(sql: SqlStorage, accountId: number): void {
  const account = sql.exec<{ type: string; children: number }>('SELECT a.type, (SELECT count(*) FROM accounts c WHERE c.parent_id = a.id) AS children FROM accounts a WHERE a.id = ?', accountId).toArray()[0]
  if (!account) throw new LedgerError('Akun tidak ditemukan.', 'accountId', 404)
  if (account.type !== 'cash' && account.type !== 'bank') throw new LedgerError('Rekonsiliasi hanya untuk akun kas atau bank.', 'accountId')
  if (account.children > 0) throw new LedgerError('Akun induk tidak bisa direkonsiliasi. Pilih sub-akunnya.', 'accountId')
}

type Last = { id: number; statement_date: string; statement_balance: number }
const lastOf = (sql: SqlStorage, accountId: number) => sql.exec<Last>('SELECT id, statement_date, statement_balance FROM reconciliations WHERE account_id = ? ORDER BY id DESC LIMIT 1', accountId).toArray()[0]

// Each source's total on the account up to the date, not yet cleared by any reconciliation of the account. A source that
// nets to nothing there is not an item. `matched`: a statement line of the account is still linked to it at that total.
const ITEMS = `SELECT e.source_type, e.source_id, ${SOURCE_NUMBER} AS number, e.date, e.memo, e.amount,
    EXISTS (SELECT 1 FROM statement_lines l WHERE l.account_id = ?1 AND l.status IN ('categorized', 'matched') AND l.source_type = e.source_type AND l.source_id = e.source_id AND l.amount = e.amount) AS matched
  FROM (SELECT x.source_type, x.source_id, max(x.date) AS date, coalesce(max(x.memo), '') AS memo, sum(x.debit - x.credit) AS amount
    FROM ledger_entries x WHERE x.account_id = ?1 AND x.date <= ?2 GROUP BY x.source_type, x.source_id HAVING sum(x.debit - x.credit) != 0) e
  WHERE NOT EXISTS (SELECT 1 FROM reconciled_items i JOIN reconciliations r ON r.id = i.reconciliation_id WHERE r.account_id = ?1 AND i.source_type = e.source_type AND i.source_id = e.source_id)
  ORDER BY e.date, e.source_type, e.source_id`

/**
 * What a reconciliation of the account up to `date` can clear: the sources not cleared before, oldest first, and the last
 * reconciliation's date and balance. The date must come after the last reconciliation's, not be in the future, and not
 * precede the books. Throws LedgerError (run inside `posting(...)`). Writes nothing.
 */
export function reconcilePlan(sql: SqlStorage, accountId: number, date: string): ReconcilePlan {
  const books = getBooks(sql)
  if (!books) throw new LedgerError(NOT_SET_UP.error, undefined, 409)
  bankAccount(sql, accountId)
  if (!isDate(date)) throw new LedgerError('Tanggal mutasi tidak valid.', 'statementDate')
  if (date < books.books_start_date) throw new LedgerError(`Tanggal sebelum mulai pembukuan (${showDate(books.books_start_date)}).`, 'statementDate')
  if (date > todayIn(books.timezone)) throw new LedgerError('Tanggal mutasi belum tiba.', 'statementDate')
  const last = lastOf(sql, accountId)
  if (last && date <= last.statement_date) throw new LedgerError(`Tanggal harus setelah rekonsiliasi terakhir (${showDate(last.statement_date)}).`, 'statementDate')
  const items = sql.exec<Omit<ReconcileItem, 'matched'> & { matched: number }>(ITEMS, accountId, date).toArray().map((row) => ({ ...row, matched: row.matched === 1 }))
  return { previous: last ? { date: last.statement_date, balance: last.statement_balance } : null, items }
}

// What a cleared source posts to the account now, up to the date it was cleared at (i is a reconciled item, r its reconciliation).
const CURRENT_AMOUNT = `(SELECT coalesce(sum(x.debit - x.credit), 0) FROM ledger_entries x WHERE x.account_id = r.account_id AND x.source_type = i.source_type AND x.source_id = i.source_id AND x.date <= r.statement_date)`

const ROWS = `SELECT r.id, r.account_id, r.statement_date, r.statement_balance, r.previous_balance, r.done_at, u.username AS done_by_name,
    coalesce((SELECT sum(i.amount) FROM reconciled_items i WHERE i.reconciliation_id = r.id), 0) AS cleared,
    (SELECT count(*) FROM reconciled_items i WHERE i.reconciliation_id = r.id) AS item_count,
    (SELECT count(*) FROM reconciled_items i WHERE i.reconciliation_id = r.id AND i.amount != ${CURRENT_AMOUNT}) AS changed,
    r.id = (SELECT max(o.id) FROM reconciliations o WHERE o.account_id = r.account_id) AS latest
  FROM reconciliations r LEFT JOIN users u ON u.id = r.done_by`

type Row = Omit<ReconciliationRow, 'latest'> & { latest: number }
const toRow = (row: Row): ReconciliationRow => ({ ...row, latest: row.latest === 1 })

/** The account's reconciliations, newest first. */
export function listReconciliations(sql: SqlStorage, accountId: number): ReconciliationRow[] {
  return sql.exec<Row>(`${ROWS} WHERE r.account_id = ? ORDER BY r.id DESC`, accountId).toArray().map(toRow)
}

/** One reconciliation with its items as they were cleared, each with what its source posts to the account now (`changed` when that differs; a deleted source posts nothing). */
export function getReconciliation(sql: SqlStorage, id: number): ReconciliationDetail | null {
  const row = sql.exec<Row>(`${ROWS} WHERE r.id = ?`, id).toArray()[0]
  if (!row) return null
  const items = sql.exec<Omit<ReconciliationItem, 'changed'>>(`SELECT i.source_type, i.source_id, i.number, i.date, i.memo, i.amount, ${CURRENT_AMOUNT} AS current_amount
    FROM reconciled_items i JOIN reconciliations r ON r.id = i.reconciliation_id WHERE i.reconciliation_id = ? ORDER BY i.date, i.source_type, i.source_id`, id).toArray()
  return { ...toRow(row), items: items.map((item) => ({ ...item, changed: item.amount !== item.current_amount })) }
}

/**
 * Finishes a reconciliation: the ticked sources must all be items of the plan for that date, and together explain the
 * change in the statement's balance since the last reconciliation exactly (difference zero). Stores it with each item's
 * amount. Throws LedgerError; run inside `posting(...)`. Posts and changes nothing in the ledger.
 */
export function finishReconciliation(sql: SqlStorage, userId: number, input: ReconcileInput): { reconciliation: ReconciliationDetail } {
  const books = getBooks(sql)!
  const plan = reconcilePlan(sql, input.accountId, input.statementDate)
  const byKey = new Map(plan.items.map((item) => [`${item.source_type}:${item.source_id}`, item]))
  const chosen = new Map<string, ReconcileItem>()
  for (const { sourceType, sourceId } of input.items) {
    const key = `${sourceType}:${sourceId}`
    const item = byKey.get(key)
    if (!item) throw new LedgerError('Ada transaksi yang tidak bisa direkonsiliasi: sudah direkonsiliasi, atau tidak ada di akun ini sampai tanggal itu. Muat ulang daftarnya.', 'items', 409)
    chosen.set(key, item)
  }
  const previous = plan.previous?.balance ?? 0
  const cleared = [...chosen.values()].reduce((sum, item) => sum + item.amount, 0)
  const difference = input.statementBalance - previous - cleared
  if (difference !== 0) {
    const money = (value: number) => formatNumber(value, { decimals: decimalsOf(sql, books.base_currency) })
    throw new LedgerError(`Masih ada selisih ${money(difference)}: saldo akhir ${money(input.statementBalance)} dikurangi saldo sebelumnya ${money(previous)} dikurangi transaksi terpilih ${money(cleared)}.`, 'statementBalance')
  }
  const id = sql.exec<{ id: number }>('INSERT INTO reconciliations (account_id, statement_date, statement_balance, previous_balance, done_by) VALUES (?, ?, ?, ?, ?) RETURNING id',
    input.accountId, input.statementDate, input.statementBalance, previous, userId).one().id
  for (const item of chosen.values()) sql.exec('INSERT INTO reconciled_items (reconciliation_id, source_type, source_id, amount, number, date, memo) VALUES (?, ?, ?, ?, ?, ?, ?)', id, item.source_type, item.source_id, item.amount, item.number, item.date, item.memo)
  return { reconciliation: getReconciliation(sql, id)! }
}

/** Undoes a reconciliation: only the account's newest. Its items become open again; no entry changes. */
export function undoReconciliation(sql: SqlStorage, id: number): { deleted: true } {
  const found = sql.exec<{ account_id: number }>('SELECT account_id FROM reconciliations WHERE id = ?', id).toArray()[0]
  if (!found) throw missing()
  if (lastOf(sql, found.account_id)?.id !== id) throw new LedgerError('Hanya rekonsiliasi terbaru yang bisa dibatalkan. Batalkan yang lebih baru lebih dulu.', undefined, 409)
  sql.exec('DELETE FROM reconciled_items WHERE reconciliation_id = ?', id)
  sql.exec('DELETE FROM reconciliations WHERE id = ?', id)
  return { deleted: true }
}
