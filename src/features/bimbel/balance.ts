import { getSetting } from '@/features/settings/read'
import { actorOf, allow, manager, scopeBranch, studentOf } from './access'
import { allocate, fill, frozen, owedChanged, release, sharesFor, sumBy } from './allocations'
import { writeAudit } from './audit'
import {
  asRecord, conflict, dateValue, intValue, invalid, isError, moneyValue, notFound, parseShares, text,
  type BalanceEntry, type BalanceKind, type BalanceUse, type BimbelError, type CreditNote, type CreditResult, type StudentBalance,
} from './contract'
import { businessToday } from './defaults'
import { CREDITED_SQL, PAID_SQL } from './line-money'
import { UNUSED_SQL, usedSessions } from './packages'
import { dateOfInstant } from './time'

// A student's money balance (SPEC 6.11): a ledger that only grows, credit notes, and refunds. The balance is the sum of the
// ledger and never goes below 0: each operation checks that with its own message before it writes. Undoing adds the
// opposite row. Cash is written only when money comes in (payments.ts) or goes out (`refund`), never when a balance is used.

export const balanceOf = (sql: SqlStorage, studentId: number) =>
  sql.exec<{ n: number }>('SELECT coalesce(sum(delta), 0) AS n FROM bimbel_balance WHERE student_id = ?', studentId).one().n

type Owner = { id: number; branch_id: number }
type Reason = { kind: BalanceKind; note: string; by: number | null; payment?: number; creditNote?: number; undoes?: number }

/** Adds a row to the ledger and returns its id. The caller checked that the balance does not go below 0. */
export const post = (sql: SqlStorage, student: Owner, delta: number, { kind, note, by, payment, creditNote, undoes }: Reason) =>
  sql.exec<{ id: number }>('INSERT INTO bimbel_balance (student_id, branch_id, delta, kind, payment_id, credit_note_id, undoes, note, recorded_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id',
    student.id, student.branch_id, delta, kind, payment ?? null, creditNote ?? null, undoes ?? null, note, by).one().id

type LedgerRow = { id: number; student_id: number; branch_id: number; delta: number; kind: BalanceKind; note: string; student_name: string }
const LEDGER_ROW = 'SELECT b.id, b.student_id, b.branch_id, b.delta, b.kind, b.note, s.name AS student_name FROM bimbel_balance b JOIN bimbel_students s ON s.id = b.student_id WHERE'

/** The row that brought money in with a payment or a credit note, or undefined when none did. */
export const incomeRow = (sql: SqlStorage, source: 'payment_id' | 'credit_note_id', id: number) =>
  sql.exec<LedgerRow>(`${LEDGER_ROW} b.${source} = ? AND b.kind IN ('lebih', 'nota')`, id).toArray()[0]

/** Reverses a row. The caller checked that the balance allows it. */
export const reverse = (sql: SqlStorage, row: LedgerRow, by: number, note: string) =>
  post(sql, { id: row.student_id, branch_id: row.branch_id }, -row.delta, { kind: 'batal', undoes: row.id, note, by })

const reasonOf = (value: unknown) => text(asRecord(value)?.reason, 300) ?? invalid('Alasan wajib diisi.', { reason: 'Alasan wajib diisi.' })

/** The central admin, or the 403 for anyone else. */
function central(sql: SqlStorage, userId: number) {
  const actor = actorOf(sql, userId)
  return allow(actor, 'pusat') ?? actor
}

// ---------- Using it ----------

/** Marks a use nobody asked for. `recorded_by` alone cannot tell: it is also empty when the account was deleted. */
const AUTOMATIC = ' · otomatis'

/** `{ invoices: [{ invoiceId, amount }] }`: pays invoices from the balance, one ledger row each. Not a cash entry. */
export function useBalance(sql: SqlStorage, userId: number, studentId: number, value: unknown): { balance: number } | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const student = studentOf(sql, actor, studentId)
  if (!student) return notFound('Siswa')
  const items = parseShares(asRecord(value)?.invoices)
  if (isError(items)) return items
  if (!items.length) return invalid('Pilih minimal satu tagihan.')
  const shares = sharesFor(sql, studentId, items)
  if (isError(shares)) return shares
  const total = shares.reduce((sum, share) => sum + share.amount, 0)
  const balance = balanceOf(sql, studentId)
  if (total > balance) return conflict('Saldo tidak cukup.')
  const numbers = spend(sql, student, shares, userId, '')
  writeAudit(sql, actor, { action: 'Saldo dipakai', branchId: student.branch_id, detail: { studentId, name: student.name, amount: total, invoices: numbers } })
  return { balance: balance - total }
}

/** Writes checked uses, one ledger row per invoice, so each can be undone alone. Returns the invoice numbers. */
function spend(sql: SqlStorage, student: Owner, shares: ReturnType<typeof fill>, by: number | null, mark: string): string[] {
  return [...sumBy(shares, share => share.invoiceId)].map(([invoiceId, amount]) => {
    const { number } = sql.exec<{ number: string }>('SELECT number FROM bimbel_invoices WHERE id = ?', invoiceId).one()
    allocate(sql, { balance: post(sql, student, -amount, { kind: 'pakai', note: number + mark, by }) }, shares.filter(share => share.invoiceId === invoiceId))
    return number
  })
}

/** Uses what balance there is on invoices just issued, in the order given (oldest due first), unless that is turned off. */
export function applyBalance(sql: SqlStorage, student: Owner, invoiceIds: number[]) {
  let left = balanceOf(sql, student.id)
  if (left === 0 || !getSetting(sql, 'bimbel.autoApplyBalance')) return
  for (const id of invoiceIds) {
    const shares = fill(sql, id, left)
    spend(sql, student, shares, null, AUTOMATIC)
    left -= shares.reduce((sum, share) => sum + share.amount, 0)
  }
}

// ---------- Paying it out, and undoing a use or a refund ----------

/** `{ amount, date, note }`. Central admin only: pays part of the balance back, as a cash entry `keluar`. */
export function refund(sql: SqlStorage, userId: number, studentId: number, value: unknown): { balance: number } | BimbelError {
  const actor = central(sql, userId)
  if (isError(actor)) return actor
  const student = studentOf(sql, actor, studentId)
  if (!student) return notFound('Siswa')
  const input = asRecord(value)
  const amount = moneyValue(input?.amount)
  if (amount === null) return invalid('Nominal minimal Rp 1.', { amount: 'Nominal minimal Rp 1.' })
  const today = businessToday(sql)
  const date = input?.date === undefined || input.date === '' ? today : dateValue(input.date)
  if (!date || date > today) return invalid('Tanggal tidak valid (tidak boleh di masa depan).', { date: 'Tanggal tidak valid (tidak boleh di masa depan).' })
  const note = text(input?.note, 300, true)
  if (note === null) return invalid('Keterangan paling banyak 300 karakter.', { note: 'Keterangan paling banyak 300 karakter.' })
  const balance = balanceOf(sql, studentId)
  if (amount > balance) return conflict('Nominal melebihi saldo siswa.')
  const row = post(sql, student, -amount, { kind: 'kembali', note: note || 'Dikembalikan ke orang tua', by: userId })
  sql.exec("INSERT INTO bimbel_cash (branch_id, date, type, category, amount, note, source, source_id, recorded_by) VALUES (?, ?, 'keluar', 'Pengembalian', ?, ?, 'pengembalian', ?, ?)",
    student.branch_id, date, amount, `Pengembalian saldo, ${student.name}`, row, userId)
  writeAudit(sql, actor, { action: 'Saldo dikembalikan', branchId: student.branch_id, detail: { studentId, name: student.name, amount, date } })
  return { balance: balance - amount }
}

/** `{ reason }`. Central admin only: undoes a use (the invoice is owed again) or a refund (its cash entry is struck). */
export function undoEntry(sql: SqlStorage, userId: number, id: number, value: unknown): { ok: true } | BimbelError {
  const actor = central(sql, userId)
  if (isError(actor)) return actor
  const row = sql.exec<LedgerRow>(`${LEDGER_ROW} b.id = ? AND b.kind IN ('pakai', 'kembali')`, id).toArray()[0]
  if (!row) return notFound('Catatan saldo')
  const reason = reasonOf(value)
  if (isError(reason)) return reason
  const use = row.kind === 'pakai'
  if (sql.exec('SELECT 1 FROM bimbel_balance WHERE undoes = ?', id).toArray().length) return conflict(use ? 'Pemakaian saldo ini sudah dibatalkan.' : 'Pengembalian ini sudah dibatalkan.')
  const stuck = use && frozen(sql, { balance: id })
  if (stuck) return stuck
  const now = new Date().toISOString()
  if (use) release(sql, { balance: id }, now)
  else sql.exec("UPDATE bimbel_cash SET voided_at = ? WHERE source = 'pengembalian' AND source_id = ? AND voided_at IS NULL", now, id)
  reverse(sql, row, userId, `${use ? 'Pemakaian' : 'Pengembalian'} dibatalkan: ${reason}`)
  writeAudit(sql, actor, { action: use ? 'Pemakaian saldo dibatalkan' : 'Pengembalian dibatalkan', branchId: row.branch_id, detail: { studentId: row.student_id, name: row.student_name, amount: -row.delta, note: row.note, reason } })
  return { ok: true }
}

// ---------- Credit notes ----------

type NotedLine = { id: number; amount: number; unused: number | null; credited: number; paid: number; invoice_id: number; number: string; voided_at: string | null; student_id: number; branch_id: number; student_name: string }

/**
 * `{ amount, reason, sessions }`. Central admin only: lowers an issued line, first what is owed on it; the rest, already
 * paid, goes to the balance. On a session package it cancels `sessions` that were not used; a note that takes all that is
 * left of the line cancels all of them, so a package nobody paid for never grants any.
 */
export function creditNote(sql: SqlStorage, userId: number, lineId: number, value: unknown): CreditResult | BimbelError {
  const actor = central(sql, userId)
  if (isError(actor)) return actor
  const line = sql.exec<NotedLine>(`SELECT l.id, l.amount, CASE WHEN l.sessions IS NOT NULL THEN ${UNUSED_SQL} END AS unused, ${CREDITED_SQL} AS credited, ${PAID_SQL} AS paid, x.id AS invoice_id, x.number, x.voided_at, x.student_id, x.branch_id, s.name AS student_name
    FROM bimbel_invoice_lines l JOIN bimbel_invoices x ON x.id = l.invoice_id JOIN bimbel_students s ON s.id = x.student_id WHERE l.id = ?`, lineId).toArray()[0]
  if (!line) return notFound('Baris tagihan')
  if (line.voided_at) return conflict('Tagihan dibatalkan.')
  const amount = moneyValue(asRecord(value)?.amount)
  if (amount === null) return invalid('Nominal minimal Rp 1.', { amount: 'Nominal minimal Rp 1.' })
  if (amount > line.amount - line.credited) return invalid('Nominal melebihi nilai tagihan ini.', { amount: 'Nominal melebihi nilai tagihan ini.' })
  let sessions = 0
  if (line.unused !== null) {
    const asked = intValue(asRecord(value)?.sessions, 0, 200)
    if (asked === null) return invalid('Isi jumlah sesi yang dibatalkan, 0 bila tidak ada.', { sessions: 'Isi jumlah sesi yang dibatalkan, 0 bila tidak ada.' })
    const limit = `Paling banyak ${line.unused} sesi yang belum dipakai.`
    if (asked > line.unused) return invalid(limit, { sessions: limit })
    sessions = amount === line.amount - line.credited ? line.unused : asked
  }
  const reason = reasonOf(value)
  if (isError(reason)) return reason
  const cut = Math.min(amount, line.amount - line.credited - line.paid)
  const toBalance = amount - cut
  const { id } = sql.exec<{ id: number }>('INSERT INTO bimbel_credit_notes (line_id, amount, to_balance, sessions, reason, recorded_by) VALUES (?, ?, ?, ?, ?, ?) RETURNING id', lineId, amount, toBalance, sessions, reason, userId).one()
  sql.exec('UPDATE bimbel_invoices SET owed = owed - ?, paid = paid - ? WHERE id = ?', cut, toBalance, line.invoice_id)
  owedChanged(sql, line.invoice_id)
  if (toBalance) post(sql, { id: line.student_id, branch_id: line.branch_id }, toBalance, { kind: 'nota', creditNote: id, note: `Nota kredit ${line.number}`, by: userId })
  writeAudit(sql, actor, { action: 'Nota kredit dibuat', branchId: line.branch_id, detail: { creditNoteId: id, studentId: line.student_id, name: line.student_name, number: line.number, amount, toBalance, sessions: sessions || undefined, reason } })
  return { id, toBalance, sessions }
}

/** `{ reason }`. Central admin only: puts the line back as it was, while the part in the balance is unspent. */
export function voidCreditNote(sql: SqlStorage, userId: number, id: number, value: unknown): { ok: true } | BimbelError {
  const actor = central(sql, userId)
  if (isError(actor)) return actor
  const note = sql.exec<{ amount: number; to_balance: number; voided_at: string | null; invoice_id: number; number: string; student_id: number; branch_id: number }>(`SELECT n.amount, n.to_balance, n.voided_at, x.id AS invoice_id, x.number, x.student_id, x.branch_id
    FROM bimbel_credit_notes n JOIN bimbel_invoice_lines l ON l.id = n.line_id JOIN bimbel_invoices x ON x.id = l.invoice_id WHERE n.id = ?`, id).toArray()[0]
  if (!note) return notFound('Nota kredit')
  const reason = reasonOf(value)
  if (isError(reason)) return reason
  if (note.voided_at) return conflict('Nota kredit ini sudah dibatalkan.')
  if (note.to_balance > balanceOf(sql, note.student_id)) return conflict('Saldo dari nota kredit ini sudah dipakai. Batalkan pemakaian saldonya dulu.')
  if (note.to_balance) reverse(sql, incomeRow(sql, 'credit_note_id', id)!, userId, `Nota kredit ${note.number} dibatalkan: ${reason}`)
  sql.exec('UPDATE bimbel_credit_notes SET voided_at = ?, void_reason = ? WHERE id = ?', new Date().toISOString(), reason, id)
  sql.exec('UPDATE bimbel_invoices SET owed = owed + ?, paid = paid + ? WHERE id = ?', note.amount - note.to_balance, note.to_balance, note.invoice_id)
  owedChanged(sql, note.invoice_id)
  writeAudit(sql, actor, { action: 'Nota kredit dibatalkan', branchId: note.branch_id, detail: { creditNoteId: id, studentId: note.student_id, number: note.number, amount: note.amount, reason } })
  return { ok: true }
}

// ---------- Reading ----------

/** `Buku saldo`, newest first, each row with the balance after it. Money that moved carries its own date, the rest the day it was recorded. */
export function ledgerOf(sql: SqlStorage, studentId: number): BalanceEntry[] {
  const timezone = getSetting(sql, 'bimbel.timezone')
  let balance = 0
  return sql.exec<{ id: number; kind: BalanceKind; delta: number; note: string; at: string; moved_on: string | null; undone: number; used: number }>(`SELECT b.id, b.kind, b.delta, b.note, b.at, CASE b.kind WHEN 'pakai' THEN ${usedSessions('balance_id', 'b.id')} ELSE 0 END AS used, coalesce(p.paid_on, c.date) AS moved_on,
      EXISTS(SELECT 1 FROM bimbel_balance o WHERE o.undoes = b.id) AS undone
    FROM bimbel_balance b LEFT JOIN bimbel_payments p ON p.id = b.payment_id LEFT JOIN bimbel_cash c ON b.kind = 'kembali' AND c.source = 'pengembalian' AND c.source_id = b.id
    WHERE b.student_id = ? ORDER BY b.id`, studentId).toArray().map(({ at, moved_on, undone, ...row }) => {
    balance += row.delta
    return { ...row, date: moved_on ?? dateOfInstant(at, timezone), balance, undoable: undone === 0 && (row.kind === 'pakai' || row.kind === 'kembali') }
  }).reverse()
}

/** `Saldo siswa`: every student with a balance, the highest first; those who left or are archived included. */
export function listBalances(sql: SqlStorage, userId: number, branchId: number | null): { items: StudentBalance[] } | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const scope = scopeBranch(sql, actor, branchId, true)
  if (isError(scope)) return scope
  const timezone = getSetting(sql, 'bimbel.timezone')
  return {
    items: sql.exec<Omit<StudentBalance, 'changedOn'> & { at: string }>(`SELECT s.id AS studentId, s.name AS studentName, b.name AS branchName, t.balance, l.at
      FROM (SELECT student_id, sum(delta) AS balance, max(id) AS last FROM bimbel_balance GROUP BY student_id HAVING sum(delta) > 0) t
        JOIN bimbel_balance l ON l.id = t.last JOIN bimbel_students s ON s.id = t.student_id JOIN bimbel_branches b ON b.id = s.branch_id
      ${scope.branch ? 'WHERE s.branch_id = ?' : ''} ORDER BY t.balance DESC, s.name COLLATE NOCASE, s.id`, ...(scope.branch ? [scope.branch.id] : [])).toArray()
      .map(({ at, ...row }) => ({ ...row, changedOn: dateOfInstant(at, timezone) })),
  }
}

/** The balance used on one invoice, undone uses included. */
export function usesOf(sql: SqlStorage, invoiceId: number): BalanceUse[] {
  const timezone = getSetting(sql, 'bimbel.timezone')
  return sql.exec<{ id: number; amount: number; note: string; at: string; recordedBy: string | null; undone: number; used: number }>(`SELECT b.id, -b.delta AS amount, b.note, b.at, u.username AS recordedBy, ${usedSessions('balance_id', 'b.id')} AS used, EXISTS(SELECT 1 FROM bimbel_balance o WHERE o.undoes = b.id) AS undone
    FROM bimbel_balance b LEFT JOIN users u ON u.id = b.recorded_by
    WHERE b.id IN (SELECT a.balance_id FROM bimbel_invoice_lines l JOIN bimbel_allocations a ON a.line_id = l.id WHERE l.invoice_id = ? AND a.balance_id IS NOT NULL) ORDER BY b.id`, invoiceId).toArray()
    .map(({ at, note, undone, ...use }) => ({ ...use, date: dateOfInstant(at, timezone), automatic: note.endsWith(AUTOMATIC), voided: undone === 1 }))
}

/** Credit notes on one invoice, or on all of a student's, voided ones included. */
export function creditNotesOf(sql: SqlStorage, owner: 'x.id' | 'x.student_id', id: number): CreditNote[] {
  const timezone = getSetting(sql, 'bimbel.timezone')
  return sql.exec<Omit<CreditNote, 'date' | 'voided'> & { at: string; voidedAt: string | null }>(`SELECT n.id, l.invoice_id AS invoiceId, l.id AS lineId, x.number, l.description, n.amount, n.to_balance AS toBalance, n.sessions, n.reason, n.at, n.voided_at AS voidedAt, n.void_reason AS voidReason
    FROM bimbel_invoices x JOIN bimbel_invoice_lines l ON l.invoice_id = x.id JOIN bimbel_credit_notes n ON n.line_id = l.id WHERE ${owner} = ? ORDER BY n.id`, id).toArray()
    .map(({ at, voidedAt, ...note }) => ({ ...note, date: dateOfInstant(at, timezone), voided: voidedAt !== null }))
}
