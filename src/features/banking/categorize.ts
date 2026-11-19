// Clearing statement lines by categorizing (a money-in or money-out transaction made from the line) or excluding (set
// aside, posting nothing). Runs inside the Db Durable Object. Writes that post run inside `posting(...)`, so one
// refused line undoes the whole request.
import { showDate } from '@/features/ledger/contract'
import { LedgerError } from '@/features/ledger/posting'
import { EFFECTIVE_STATUS } from './statement-sql'
import { deleteTransaction, saveTransaction } from './transactions'

export type CategorizeInput = { lineIds: number[]; counterAccountId: number; contactId: number | null; memo: string; ruleId?: number }

type LineState = { id: number; account_id: number; date: string; description: string; reference: string; amount: number; status: string; stored: string; source_type: string | null; source_id: number | null }

/** A line with its status as read (`status`) and as stored (`stored`); a missing one throws 404. */
export function lineState(sql: SqlStorage, id: number): LineState {
  const line = sql.exec<LineState>(`SELECT e.id, e.account_id, e.date, e.description, e.reference, e.amount, ${EFFECTIVE_STATUS} AS status, e.status AS stored, e.source_type, e.source_id
    FROM statement_lines e WHERE e.id = ?`, id).toArray()[0]
  if (!line) throw new LedgerError('Baris mutasi tidak ditemukan.', undefined, 404)
  return line
}

const describe = (line: LineState) => `${showDate(line.date)} ${line.description.length > 40 ? `${line.description.slice(0, 40)}…` : line.description}`

/**
 * Categorizes new lines into one counter account (`ruleId`: the bank rule that chose it): each becomes a money-in (+) or money-out (−) transaction on its own
 * date, account, and amount, with `memo` (else the line's description) and the line's reference, and is linked to it.
 * Every line or none (throws LedgerError; run inside `posting(...)`). A line whose earlier link broke is linked anew.
 */
export function categorizeLines(sql: SqlStorage, userId: number, input: CategorizeInput): { categorized: number } {
  const ids = [...new Set(input.lineIds)]
  for (const id of ids) {
    const line = lineState(sql, id)
    if (line.status !== 'new') throw new LedgerError(`Baris ${describe(line)} sudah ${line.status === 'excluded' ? 'dikecualikan' : 'diproses'}.`, undefined, 409)
    let saved: number
    try {
      saved = saveTransaction(sql, userId, {
        kind: line.amount > 0 ? 'money_in' : 'money_out', number: '', date: line.date, accountId: line.account_id, counterAccountId: input.counterAccountId,
        contactId: input.contactId, amount: Math.abs(line.amount), reference: line.reference, memo: (input.memo || line.description).slice(0, 500),
      }).transaction.id
    } catch (error) {
      // Name the line when several are categorized at once; a date problem is the line's, not the form's.
      if (error instanceof LedgerError && (ids.length > 1 || error.field === 'date' || error.field === 'accountId')) {
        throw new LedgerError(`${describe(line)}: ${error.message}`, error.field === 'counterAccountId' || error.field === 'contactId' ? error.field : undefined, error.status)
      }
      throw error
    }
    sql.exec("UPDATE statement_lines SET status = 'categorized', source_type = 'bank_transaction', source_id = ?, rule_id = ? WHERE id = ?", saved, input.ruleId ?? null, id)
  }
  return { categorized: ids.length }
}

/**
 * Takes a categorization back: the transaction made from the line is deleted (refused when its date is locked) and the
 * line is new again, so the books are as before (AC-F5-02). A link that broke already is just cleared. A matched line is
 * unmatched instead.
 */
export function uncategorizeLine(sql: SqlStorage, id: number): { line: number } {
  const line = lineState(sql, id)
  if (line.stored !== 'categorized') throw new LedgerError(line.stored === 'matched' ? 'Baris ini dicocokkan, bukan dikategorikan.' : 'Baris ini belum dikategorikan.', undefined, 409)
  if (line.status === 'categorized' && line.source_type === 'bank_transaction' && line.source_id !== null) deleteTransaction(sql, line.source_id)
  sql.exec("UPDATE statement_lines SET status = 'new', source_type = NULL, source_id = NULL, rule_id = NULL WHERE id = ?", id)
  return { line: id }
}

/** Sets new lines aside (bank-only movements already in the books another way, or duplicates the bank printed); posts nothing. */
export function excludeLines(sql: SqlStorage, lineIds: readonly number[]): { excluded: number } {
  const ids = [...new Set(lineIds)]
  for (const id of ids) {
    const line = lineState(sql, id)
    if (line.status !== 'new') throw new LedgerError(`Baris ${describe(line)} tidak berstatus Baru.`, undefined, 409)
  }
  for (const id of ids) sql.exec("UPDATE statement_lines SET status = 'excluded', source_type = NULL, source_id = NULL, rule_id = NULL WHERE id = ?", id)
  return { excluded: ids.length }
}

/** Brings an excluded line back to new. */
export function includeLine(sql: SqlStorage, id: number): { line: number } {
  const line = lineState(sql, id)
  if (line.status !== 'excluded') throw new LedgerError('Baris ini tidak dikecualikan.', undefined, 409)
  sql.exec("UPDATE statement_lines SET status = 'new' WHERE id = ?", id)
  return { line: id }
}
