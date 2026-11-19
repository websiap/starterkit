// Pasted bank statements: the rules and SQL. Runs inside the Db Durable Object. A paste is read row by row
// (`statement-paste.ts`), checked against the lines already stored for the account (a line pasted again is a
// duplicate), and saved as one batch, every line or none. Lines post nothing until they are categorized or matched.
import { NOT_SET_UP, isDate, showDate, type Refusal } from '@/features/ledger/contract'
import { getBooks, SOURCE_NUMBER } from '@/features/ledger/server'
import type { ListPage } from '@/features/list/contract'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import type { ImportIssue } from '@/ui/paste/mapping'
import { todayIn } from '@/ui/period'
import { STATEMENT_STATUSES, type StatementLineRow, type StatementSummary } from './contract'
import { applyRules } from './bank-rules'
import { descriptionKey, readStatementRecord, type StatementLine, type StatementRecord } from './statement-paste'
import { EFFECTIVE_STATUS } from './statement-sql'

type Plan = { issues: ImportIssue[]; lines: StatementLine[] }

/** The cash or bank account a statement belongs to, or a refusal. */
function statementAccount(sql: SqlStorage, accountId: number): Refusal | null {
  const account = sql.exec<{ type: string; children: number }>('SELECT a.type, (SELECT count(*) FROM accounts c WHERE c.parent_id = a.id) AS children FROM accounts a WHERE a.id = ?', accountId).toArray()[0]
  if (!account) return { error: 'Akun tidak ditemukan.', status: 404 }
  if (account.type !== 'cash' && account.type !== 'bank') return { error: 'Mutasi hanya untuk akun kas atau bank.', status: 400 }
  if (account.children > 0) return { error: 'Akun induk tidak bisa menerima mutasi. Pilih sub-akunnya.', status: 400 }
  return null
}

/**
 * Reads every record and finds duplicates: a line is a duplicate when the account already holds more lines with the
 * same date, amount, and description than this paste has before it (so two equal lines in one paste both go in once).
 */
function planStatement(sql: SqlStorage, accountId: number, records: readonly StatementRecord[]): Plan | Refusal {
  const books = getBooks(sql)
  if (!books) return { ...NOT_SET_UP }
  const refusal = statementAccount(sql, accountId)
  if (refusal) return refusal
  const precision = sql.exec<{ precision: number }>('SELECT precision FROM currencies WHERE code = ?', books.base_currency).toArray()[0]?.precision ?? 0
  const today = todayIn(books.timezone)
  const issues: ImportIssue[] = []
  const lines: StatementLine[] = []
  const seen = new Map<string, number>()
  records.forEach((record, row) => {
    const result = readStatementRecord(record, row, { precision, today })
    if ('issues' in result) { issues.push(...result.issues); return }
    const { line } = result
    if (line.date < books.books_start_date) issues.push({ row, field: 'date', message: `Sebelum tanggal mulai pembukuan (${showDate(books.books_start_date)}).` })
    const key = `${line.date}|${line.amount}|${descriptionKey(line.description)}`
    const earlier = seen.get(key) ?? 0
    seen.set(key, earlier + 1)
    const stored = sql.exec<{ n: number }>('SELECT count(*) AS n FROM statement_lines WHERE account_id = ? AND date = ? AND amount = ? AND description_key = ?',
      accountId, line.date, line.amount, descriptionKey(line.description)).one().n
    if (stored > earlier) issues.push({ row, message: 'Sudah pernah ditempel (tanggal, jumlah, dan keterangan sama). Lewati baris ini.' })
    lines.push(line)
  })
  return { issues, lines }
}

/** What a paste would add: `{ issues }` per row and field (duplicates on the whole row). Writes nothing. */
export function previewStatement(sql: SqlStorage, accountId: number, records: readonly StatementRecord[]): { issues: ImportIssue[] } | Refusal {
  const plan = planStatement(sql, accountId, records)
  return 'error' in plan ? plan : { issues: plan.issues }
}

/** Saves a paste as one batch, oldest line first (a statement printed newest first is turned around), or nothing when any row has a problem. */
export function commitStatement(storage: DurableObjectStorage, userId: number, accountId: number, records: readonly StatementRecord[]): { added: number; batchId: number; categorized: number; skipped: number } | Refusal & { issues: ImportIssue[] } {
  const sql = storage.sql
  const plan = planStatement(sql, accountId, records)
  if ('error' in plan) return { ...plan, issues: [] }
  if (plan.issues.length) return { error: 'Perbaiki atau lewati baris yang ditandai, lalu tempel lagi.', status: 400, issues: plan.issues }
  const lines = plan.lines.length > 1 && plan.lines[0]!.date > plan.lines[plan.lines.length - 1]!.date ? [...plan.lines].reverse() : plan.lines
  return storage.transactionSync(() => {
    const batchId = sql.exec<{ id: number }>('INSERT INTO statement_batches (account_id, line_count, created_by) VALUES (?, ?, ?) RETURNING id', accountId, lines.length, userId).one().id
    for (const line of lines) {
      sql.exec('INSERT INTO statement_lines (account_id, batch_id, date, description, description_key, reference, amount, balance) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        accountId, batchId, line.date, line.description, descriptionKey(line.description), line.reference, line.amount, line.balance)
    }
    // Rules marked "terapkan otomatis" categorize what they fit; a line one cannot post stays new.
    const { categorized, skipped } = applyRules(storage, userId, { accountId, batchId }, true)
    return { added: lines.length, batchId, categorized, skipped }
  })
}

// The line is aliased `e` because SOURCE_NUMBER and EFFECTIVE_STATUS read it so. `broken` is a link whose source changed.
const LINES = `(SELECT e.id, e.account_id, e.batch_id, e.date, e.description, e.reference, e.amount, e.balance, ${EFFECTIVE_STATUS} AS status,
    e.status IN ('categorized', 'matched') AND ${EFFECTIVE_STATUS} = 'new' AS broken, e.source_type, e.source_id, e.rule_id, (SELECT r.name FROM bank_rules r WHERE r.id = e.rule_id) AS rule_name, ${SOURCE_NUMBER} AS source_number
  FROM statement_lines e)`

const LINE_LIST: ListSpec = {
  search: "description || ' ' || reference || ' ' || coalesce(source_number, '')",
  sort: { date: 'date', amount: 'amount' },
  defaultSort: '-date',
  facets: { status: { column: 'status', values: Object.fromEntries(STATEMENT_STATUSES.map((status) => [status, status])) } },
}

/** One account's statement lines, one page: `?q=&status=&from=&to=&sort=&page=&size=`. The newest first by default (ties by the order pasted). */
export function listStatementLines(sql: SqlStorage, accountId: number, search: string): ListPage<StatementLineRow> {
  const params = new URLSearchParams(search)
  const where = ['account_id = ?']
  const values: SqlStorageValue[] = [accountId]
  const from = params.get('from')
  const to = params.get('to')
  if (isDate(from)) { where.push('date >= ?'); values.push(from) }
  if (isDate(to)) { where.push('date <= ?'); values.push(to) }
  const page = listPage<Omit<StatementLineRow, 'broken'> & { broken: number }>(sql, LINES, '*', LINE_LIST, parseListQuery(params, LINE_LIST), { where: where.join(' AND '), params: values })
  return { total: page.total, items: page.items.map((line) => ({ ...line, broken: line.broken === 1 })) }
}

/** The status tabs' counts, the balance on the latest line that has one, and the books' balance on that line's date. */
export function statementSummary(sql: SqlStorage, accountId: number): StatementSummary {
  const counts = Object.fromEntries(STATEMENT_STATUSES.map((status) => [status, 0])) as Record<typeof STATEMENT_STATUSES[number], number>
  for (const row of sql.exec<{ status: typeof STATEMENT_STATUSES[number]; n: number }>(`SELECT ${EFFECTIVE_STATUS} AS status, count(*) AS n FROM statement_lines e WHERE e.account_id = ? GROUP BY 1`, accountId).toArray()) counts[row.status] = row.n
  const last = sql.exec<{ balance: number; date: string }>('SELECT balance, date FROM statement_lines WHERE account_id = ? AND balance IS NOT NULL ORDER BY date DESC, id DESC LIMIT 1', accountId).toArray()[0]
  const books = last ? sql.exec<{ n: number }>('SELECT coalesce(sum(debit - credit), 0) AS n FROM ledger_entries WHERE account_id = ? AND date <= ?', accountId, last.date).one().n : null
  return { ...counts, all: Object.values(counts).reduce((sum, n) => sum + n, 0), balance: last?.balance ?? null, balance_date: last?.date ?? null, books_balance: books }
}

/** Deletes one line that is new or excluded (a categorized or matched one must be undone first); an emptied batch goes too. */
export function deleteStatementLine(sql: SqlStorage, id: number): { deleted: true } | Refusal {
  const line = sql.exec<{ status: string; batch_id: number }>('SELECT status, batch_id FROM statement_lines WHERE id = ?', id).toArray()[0]
  if (!line) return { error: 'Baris mutasi tidak ditemukan.', status: 404 }
  if (line.status === 'categorized' || line.status === 'matched') return { error: 'Batalkan kategori atau pencocokannya terlebih dahulu.', status: 409 }
  sql.exec('DELETE FROM statement_lines WHERE id = ?', id)
  if (!sql.exec('SELECT 1 FROM statement_lines WHERE batch_id = ? LIMIT 1', line.batch_id).toArray().length) sql.exec('DELETE FROM statement_batches WHERE id = ?', line.batch_id)
  else sql.exec('UPDATE statement_batches SET line_count = line_count - 1 WHERE id = ?', line.batch_id)
  return { deleted: true }
}

/** Deletes a whole paste; refused while any of its lines is categorized or matched. */
export function deleteStatementBatch(sql: SqlStorage, batchId: number): { deleted: number } | Refusal {
  if (!sql.exec('SELECT 1 FROM statement_batches WHERE id = ?', batchId).toArray().length) return { error: 'Tempelan tidak ditemukan.', status: 404 }
  const used = sql.exec<{ n: number }>("SELECT count(*) AS n FROM statement_lines WHERE batch_id = ? AND status IN ('categorized', 'matched')", batchId).one().n
  if (used > 0) return { error: `${used} baris dari tempelan ini sudah dikategorikan atau dicocokkan. Batalkan dulu.`, status: 409 }
  const deleted = sql.exec<{ n: number }>('SELECT count(*) AS n FROM statement_lines WHERE batch_id = ?', batchId).one().n
  sql.exec('DELETE FROM statement_lines WHERE batch_id = ?', batchId)
  sql.exec('DELETE FROM statement_batches WHERE id = ?', batchId)
  return { deleted }
}
