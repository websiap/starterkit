// Document numbers from the `sequences` table (R-NUM-1), for journals now and every sales and purchase document
// later. Runs inside the Db Durable Object; call it in the same write that saves the document, so a refusal that rolls
// the write back also gives the number back.
import { LedgerError } from './posting'

/** The next number of a document sequence (`JU-00001`), skipping numbers already taken in `table`, and advances it. */
export function nextNumber(sql: SqlStorage, docType: string, table: string): string {
  const sequence = sql.exec<{ prefix: string; next_number: number; padding: number }>('SELECT prefix, next_number, padding FROM sequences WHERE doc_type = ?', docType).toArray()[0]
  if (!sequence) throw new Error(`No number sequence for ${docType}`)
  let at = sequence.next_number
  const format = (n: number) => `${sequence.prefix}${String(n).padStart(sequence.padding, '0')}`
  while (sql.exec(`SELECT 1 FROM ${table} WHERE number = ?`, format(at)).toArray().length) at++
  sql.exec('UPDATE sequences SET next_number = ? WHERE doc_type = ?', at + 1, docType)
  return format(at)
}

/**
 * The number a document gets when saved: the one typed, which must be unused by any other document in `table`
 * (LedgerError on `number`); else the one it already has; else the next of the sequence.
 */
export function claimNumber(sql: SqlStorage, docType: string, table: string, typed: string, stored: { id: number; number: string } | null): string {
  if (typed && sql.exec(`SELECT 1 FROM ${table} WHERE number = ? AND id != ?`, typed, stored?.id ?? 0).toArray().length) throw new LedgerError(`Nomor ${typed} sudah dipakai.`, 'number')
  return typed || stored?.number || nextNumber(sql, docType, table)
}
