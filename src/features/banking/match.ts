// Matching statement lines to what the books already hold. Runs inside the Db Durable Object. A candidate is any source
// (payment, receipt, expense, refund, bank transaction, manual journal...) whose entries on the line's account add up to
// the line's signed amount, read from the ledger so banking does not know each document table. One line to one source
// per account: a transfer between two of the business's accounts can be matched once in each account's statement.
import { showDate } from '@/features/ledger/contract'
import { LedgerError } from '@/features/ledger/posting'
import { SOURCE_NUMBER } from '@/features/ledger/server'
import { MATCH_DAYS, type MatchCandidate, type MatchCandidates, type MatchContact } from './contract'
import { lineState } from './categorize'

const MAX_CANDIDATES = 30

// Each source's total on one account. The opening balance is not a bank movement; it is never a candidate.
const SOURCES_ON_ACCOUNT = `(SELECT x.source_type, x.source_id, min(x.date) AS date, max(x.memo) AS memo, sum(x.debit - x.credit) AS amount
  FROM ledger_entries x WHERE x.account_id = ?1 AND x.source_type != 'opening' GROUP BY x.source_type, x.source_id)`

// Another line of the same account still linked to the source. Its link holds while the source posts that line's amount
// on the account (EFFECTIVE_STATUS), and the source posts `e.amount` there, so the link holds when the amounts agree.
const TAKEN = `EXISTS (SELECT 1 FROM statement_lines o WHERE o.account_id = ?1 AND o.id != ?2 AND o.status IN ('categorized', 'matched')
  AND o.source_type = e.source_type AND o.source_id = e.source_id AND o.amount = e.amount)`

const daysBetween = (a: string, b: string) => Math.round(Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000)
const fold = (text: string) => text.toUpperCase().replace(/\s+/g, '')

/**
 * What a new line can be matched to: sources with the line's amount on its account, not linked to another line there.
 * Those within MATCH_DAYS come first (ones whose number the description names first among them), then by date distance.
 * `query` narrows by number or memo. Also a contact named in the description, for creating a payment from the line.
 */
export function matchCandidates(sql: SqlStorage, lineId: number, query: string): MatchCandidates {
  const line = lineState(sql, lineId)
  const words = query.trim().toLowerCase()
  const rows = sql.exec<Omit<MatchCandidate, 'days' | 'suggested' | 'mentioned'>>(`SELECT e.source_type, e.source_id, ${SOURCE_NUMBER} AS number, e.date, coalesce(e.memo, '') AS memo, e.amount
    FROM ${SOURCES_ON_ACCOUNT} e WHERE e.amount = ?3 AND NOT ${TAKEN}`, line.account_id, line.id, line.amount).toArray()
  const said = fold(`${line.description} ${line.reference}`)
  const candidates = rows
    .filter((row) => !words || `${row.number ?? ''} ${row.memo}`.toLowerCase().includes(words))
    .map((row) => {
      const days = daysBetween(row.date, line.date)
      return { ...row, days, suggested: days <= MATCH_DAYS, mentioned: !!row.number && said.includes(fold(row.number)) }
    })
    .sort((a, b) => Number(b.suggested) - Number(a.suggested) || Number(b.mentioned) - Number(a.mentioned) || a.days - b.days || a.date.localeCompare(b.date) || a.source_id - b.source_id)
    .slice(0, MAX_CANDIDATES)
  return { candidates, contact: namedContact(sql, line.description, line.amount > 0 ? 'customer' : 'vendor') }
}

/** The active contact of that kind whose name (at least three letters) appears in the description, the longest name first. */
function namedContact(sql: SqlStorage, description: string, kind: 'customer' | 'vendor'): MatchContact | null {
  return sql.exec<MatchContact>(`SELECT id, display_name AS name FROM contacts WHERE kind = ? AND active = 1 AND length(trim(display_name)) >= 3
    AND instr(upper(?), upper(trim(display_name))) > 0 ORDER BY length(display_name) DESC, id LIMIT 1`, kind, description).toArray()[0] ?? null
}

/**
 * Matches a new line to a source. Refuses (LedgerError) a line that is not new, a source with nothing on the line's
 * account, one whose total there differs from the line, the opening balance, and a source another line of the same
 * account is linked to. Posts nothing.
 */
export function matchLine(sql: SqlStorage, lineId: number, sourceType: string, sourceId: number): { line: number } {
  const line = lineState(sql, lineId)
  if (line.status !== 'new') throw new LedgerError('Baris ini sudah diproses atau dikecualikan.', undefined, 409)
  if (sourceType === 'opening') throw new LedgerError('Saldo awal tidak bisa dicocokkan dengan mutasi.', 'source')
  const on = sql.exec<{ n: number; amount: number }>('SELECT count(*) AS n, coalesce(sum(debit - credit), 0) AS amount FROM ledger_entries WHERE source_type = ? AND source_id = ? AND account_id = ?',
    sourceType, sourceId, line.account_id).one()
  if (on.n === 0) throw new LedgerError('Transaksi itu tidak ada di rekening ini.', 'source', 404)
  if (on.amount !== line.amount) throw new LedgerError(`Jumlah transaksi di rekening ini (${on.amount}) tidak sama dengan baris mutasi (${line.amount}).`, 'source')
  const other = sql.exec<{ date: string }>(`SELECT o.date FROM statement_lines o WHERE o.account_id = ? AND o.id != ? AND o.status IN ('categorized', 'matched')
    AND o.source_type = ? AND o.source_id = ? AND o.amount = ? LIMIT 1`, line.account_id, line.id, sourceType, sourceId, on.amount).toArray()[0]
  if (other) throw new LedgerError(`Transaksi itu sudah dicocokkan dengan mutasi lain (${showDate(other.date)}).`, 'source', 409)
  sql.exec("UPDATE statement_lines SET status = 'matched', source_type = ?, source_id = ?, rule_id = NULL WHERE id = ?", sourceType, sourceId, line.id)
  return { line: line.id }
}

/** Removes a match (the source stays as it is), or clears a link that broke (categorized or matched); the line is new again. */
export function unmatchLine(sql: SqlStorage, lineId: number): { line: number } {
  const line = lineState(sql, lineId)
  const broken = line.status === 'new' && (line.stored === 'categorized' || line.stored === 'matched')
  if (line.stored !== 'matched' && !broken) throw new LedgerError('Baris ini tidak dicocokkan.', undefined, 409)
  sql.exec("UPDATE statement_lines SET status = 'new', source_type = NULL, source_id = NULL, rule_id = NULL WHERE id = ?", line.id)
  return { line: line.id }
}
