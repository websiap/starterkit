import type { ListPage } from '@/features/list/contract'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { activeBranch, actorOf, allow, reaches, scopeBranch, type Actor } from './access'
import { writeAudit } from './audit'
import { businessToday } from './defaults'
import {
  conflict, invalid, isError, notFound, parseCash, parseId, text, asRecord,
  type BimbelError, type CashEntry, type CashReport, type CashSource, type CashType, type CategoryTotal,
} from './contract'

// The cash book (SPEC 7). Pusat and cabang only. Tuition and registration entries are made by their source; manual
// entries are edited or voided by a branch admin within the same month and by the central admin at any time.

type Row = {
  id: number; branch_id: number; branch_name: string; date: string; type: CashType; category: string; amount: number; note: string
  source: CashSource; voided_at: string | null; username: string | null
}

const FROM = 'bimbel_cash c JOIN bimbel_branches b ON b.id = c.branch_id LEFT JOIN users u ON u.id = c.recorded_by'
const COLUMNS = 'c.id, c.branch_id, b.name AS branch_name, c.date, c.type, c.category, c.amount, c.note, c.source, c.voided_at, u.username'

function manager(sql: SqlStorage, userId: number): Actor | BimbelError {
  const actor = actorOf(sql, userId)
  return allow(actor, 'pusat', 'cabang') ?? actor
}

const monthOfDate = (date: string) => date.slice(0, 7)

function editable(actor: Actor, row: Pick<Row, 'source' | 'voided_at' | 'date'>, today: string): boolean {
  if (row.source !== 'manual' || row.voided_at !== null) return false
  return actor.role === 'pusat' || monthOfDate(row.date) === monthOfDate(today)
}

const entry = (actor: Actor, row: Row, today: string): CashEntry => ({
  id: row.id, branchId: row.branch_id, branchName: row.branch_name, date: row.date, type: row.type, category: row.category, amount: row.amount, note: row.note,
  source: row.source, voided: row.voided_at !== null, recordedBy: row.username, editable: editable(actor, row, today),
})

const CASH_LIST: ListSpec = {
  search: "(c.category || ' ' || c.note)",
  sort: { date: 'c.date', amount: 'c.amount', category: 'c.category COLLATE NOCASE' },
  defaultSort: '-date',
  facets: { tipe: { column: 'c.type', values: { masuk: 'masuk', keluar: 'keluar' } } },
  tieBreaker: 'c.id',
}

function period(params: URLSearchParams, today: string): { year: number; month: number } {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(params.get('bulan') ?? '')
  return match ? { year: Number(match[1]), month: Number(match[2]) } : { year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) }
}

const monthStart = (year: number, month: number) => `${year}-${String(month).padStart(2, '0')}-01`
const monthEnd = (year: number, month: number) => monthStart(month === 12 ? year + 1 : year, month === 12 ? 1 : month + 1)

/** `search`: bulan (`YYYY-MM`, default this month), cabang, tipe, q, sort, page, size. */
export function listCash(sql: SqlStorage, userId: number, search: string): ListPage<CashEntry> | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const params = new URLSearchParams(search)
  const requested = params.get('cabang')
  const branchId = requested ? parseId(requested) : null
  if (requested && branchId === null) return invalid('Cabang tidak valid.')
  const scope = scopeBranch(sql, actor, branchId, true)
  if (isError(scope)) return scope
  const today = businessToday(sql)
  const { year, month } = period(params, today)
  const where = ['c.date >= ?', 'c.date < ?']
  const values: SqlStorageValue[] = [monthStart(year, month), monthEnd(year, month)]
  if (scope.branch) { where.push('c.branch_id = ?'); values.push(scope.branch.id) }
  const page = listPage<Row>(sql, FROM, COLUMNS, CASH_LIST, parseListQuery(params, CASH_LIST), { where: where.join(' AND '), params: values })
  return { items: page.items.map(row => entry(actor, row, today)), total: page.total }
}

/** The distinct categories used in a branch, for suggestions in the form. */
export function categories(sql: SqlStorage, userId: number, branchId: number | null): { items: string[] } | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const scope = scopeBranch(sql, actor, branchId, true)
  if (isError(scope)) return scope
  const rows = sql.exec<{ category: string }>(`SELECT category, count(*) AS n FROM bimbel_cash WHERE source = 'manual' ${scope.branch ? 'AND branch_id = ?' : ''} GROUP BY category ORDER BY n DESC, category LIMIT 30`, ...(scope.branch ? [scope.branch.id] : [])).toArray()
  return { items: rows.map(row => row.category) }
}

export function createCash(sql: SqlStorage, userId: number, branchId: number | null, value: unknown): CashEntry | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const scope = activeBranch(sql, actor, branchId)
  if (isError(scope)) return scope
  const input = parseCash(value)
  if (isError(input)) return input
  const id = sql.exec<{ id: number }>("INSERT INTO bimbel_cash (branch_id, date, type, category, amount, note, source, recorded_by) VALUES (?, ?, ?, ?, ?, ?, 'manual', ?) RETURNING id",
    scope.branch.id, input.date, input.type, input.category, input.amount, input.note, userId).one().id
  writeAudit(sql, actor, { action: 'Kas dicatat', branchId: scope.branch.id, detail: { id, ...input } })
  return entry(actor, sql.exec<Row>(`SELECT ${COLUMNS} FROM ${FROM} WHERE c.id = ?`, id).one(), businessToday(sql))
}

/** A cash row the actor may reach, with the rule for changing it applied. */
function changeable(sql: SqlStorage, actor: Actor, id: number): { row: Row; today: string } | BimbelError {
  const row = sql.exec<Row>(`SELECT ${COLUMNS} FROM ${FROM} WHERE c.id = ?`, id).toArray()[0]
  if (!row || !reaches(actor, row.branch_id)) return notFound('Catatan kas')
  if (row.source !== 'manual') return conflict('Catatan otomatis diubah lewat sumbernya (batalkan kwitansinya).')
  if (row.voided_at !== null) return conflict('Catatan kas ini sudah dibatalkan.')
  const today = businessToday(sql)
  if (!editable(actor, row, today)) return forbidden_month()
  return { row, today }
}

const forbidden_month = (): BimbelError => ({ error: 'Admin cabang hanya dapat mengubah catatan bulan berjalan. Hubungi Admin Pusat.', status: 403 })

export function updateCash(sql: SqlStorage, userId: number, id: number, value: unknown): CashEntry | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const found = changeable(sql, actor, id)
  if (isError(found)) return found
  const input = parseCash(value)
  if (isError(input)) return input
  if (actor.role === 'cabang' && monthOfDate(input.date) !== monthOfDate(found.today)) return forbidden_month()
  sql.exec('UPDATE bimbel_cash SET date = ?, type = ?, category = ?, amount = ?, note = ? WHERE id = ?', input.date, input.type, input.category, input.amount, input.note, id)
  writeAudit(sql, actor, { action: 'Kas diubah', branchId: found.row.branch_id, detail: { id, before: { date: found.row.date, type: found.row.type, category: found.row.category, amount: found.row.amount }, after: input } })
  return entry(actor, sql.exec<Row>(`SELECT ${COLUMNS} FROM ${FROM} WHERE c.id = ?`, id).one(), found.today)
}

export function voidCash(sql: SqlStorage, userId: number, id: number, value: unknown): { ok: true } | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const found = changeable(sql, actor, id)
  if (isError(found)) return found
  const reason = text(asRecord(value)?.reason, 300, true) ?? ''
  sql.exec("UPDATE bimbel_cash SET voided_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?", id)
  writeAudit(sql, actor, { action: 'Kas dibatalkan', branchId: found.row.branch_id, detail: { id, type: found.row.type, category: found.row.category, amount: found.row.amount, reason } })
  return { ok: true }
}

// ---------- Report ----------

/** Totals of non-voided entries of one month: income, expense, net, per category; the central admin also gets each branch. */
export function report(sql: SqlStorage, userId: number, branchId: number | null, bulan: string | null): CashReport | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const scope = scopeBranch(sql, actor, branchId, true)
  if (isError(scope)) return scope
  const { year, month } = period(new URLSearchParams(bulan ? { bulan } : {}), businessToday(sql))
  const args: SqlStorageValue[] = [monthStart(year, month), monthEnd(year, month)]
  const branchSql = scope.branch ? 'AND branch_id = ?' : ''
  if (scope.branch) args.push(scope.branch.id)
  const rows = sql.exec<CategoryTotal>(`SELECT type, category, sum(amount) AS total, count(*) AS count FROM bimbel_cash WHERE voided_at IS NULL AND date >= ? AND date < ? ${branchSql}
    GROUP BY type, category ORDER BY type DESC, total DESC, category`, ...args).toArray()
  const income = rows.filter(row => row.type === 'masuk').reduce((sum, row) => sum + row.total, 0)
  const expense = rows.filter(row => row.type === 'keluar').reduce((sum, row) => sum + row.total, 0)
  const branches = actor.role === 'pusat' ? sql.exec<{ id: number; name: string; income: number; expense: number }>(
    `SELECT b.id, b.name, coalesce(sum(CASE WHEN c.type = 'masuk' THEN c.amount END), 0) AS income, coalesce(sum(CASE WHEN c.type = 'keluar' THEN c.amount END), 0) AS expense
     FROM bimbel_branches b LEFT JOIN bimbel_cash c ON c.branch_id = b.id AND c.voided_at IS NULL AND c.date >= ? AND c.date < ? GROUP BY b.id ORDER BY b.name COLLATE NOCASE`, args[0]!, args[1]!).toArray()
    .map(row => ({ branchId: row.id, name: row.name, income: row.income, expense: row.expense, net: row.income - row.expense })) : []
  return { year, month, branchId: scope.branch?.id ?? null, income, expense, net: income - expense, categories: rows, branches }
}

const csvCell = (value: string | number): string => {
  const raw = String(value)
  // A cell that starts like a formula is prefixed so a spreadsheet shows it as text.
  const safe = /^[=+\-@\t\r]/.test(raw) && typeof value === 'string' ? `'${raw}` : raw
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}

/** The month's entries as CSV (voided ones are listed with a status column and left out of the totals). */
export function exportCsv(sql: SqlStorage, userId: number, branchId: number | null, bulan: string | null): { filename: string; csv: string } | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const scope = scopeBranch(sql, actor, branchId, true)
  if (isError(scope)) return scope
  const { year, month } = period(new URLSearchParams(bulan ? { bulan } : {}), businessToday(sql))
  const rows = sql.exec<Row>(`SELECT ${COLUMNS} FROM ${FROM} WHERE c.date >= ? AND c.date < ? ${scope.branch ? 'AND c.branch_id = ?' : ''} ORDER BY c.date, c.id`,
    monthStart(year, month), monthEnd(year, month), ...(scope.branch ? [scope.branch.id] : [])).toArray()
  const lines = [['Tanggal', 'Cabang', 'Jenis', 'Kategori', 'Nominal', 'Catatan', 'Sumber', 'Status'].join(',')]
  for (const row of rows) lines.push([row.date, row.branch_name, row.type === 'masuk' ? 'Masuk' : 'Keluar', row.category, row.amount, row.note, row.source, row.voided_at ? 'Batal' : 'Sah'].map(csvCell).join(','))
  const live = rows.filter(row => row.voided_at === null)
  const income = live.filter(row => row.type === 'masuk').reduce((sum, row) => sum + row.amount, 0)
  const expense = live.filter(row => row.type === 'keluar').reduce((sum, row) => sum + row.amount, 0)
  lines.push(['', '', '', 'Total masuk', income].map(csvCell).join(','), ['', '', '', 'Total keluar', expense].map(csvCell).join(','), ['', '', '', 'Selisih', income - expense].map(csvCell).join(','))
  return { filename: `kas-${scope.branch?.code ?? 'semua'}-${year}-${String(month).padStart(2, '0')}.csv`, csv: `﻿${lines.join('\r\n')}\r\n` }
}

