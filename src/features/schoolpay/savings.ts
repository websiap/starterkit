import { allow, schoolOf, today, type Actor } from './access'
import { writeAudit } from './audit'
import { conflict, invalid, isError, notFound, parseSavings, text, asRecord, type SavingsEntry, type SavingsType, type SchoolpayError, type StudentSavings } from './contract'
import { nextNumber } from './counter'
import { studentById } from './students'

// Student savings (SPEC 8): a ledger of deposits and withdrawals; balance = deposits − withdrawals not voided. A
// withdrawal never exceeds the balance. Corrections are voids with a reason. An entry linked to a tuition transaction
// (paid from or into savings) is voided with that transaction, not on its own.

export const balanceOf = (sql: SqlStorage, studentId: number): number =>
  sql.exec<{ b: number }>(`SELECT coalesce(sum(CASE type WHEN 'deposit' THEN amount ELSE -amount END), 0) AS b
    FROM schoolpay_savings WHERE student_id = ? AND voided_at IS NULL`, studentId).one().b

/** Inserts an entry with the next savings number. The caller has checked the balance and who may do this. */
export function insertEntry(sql: SqlStorage, entry: { studentId: number; date: string; type: SavingsType; amount: number; methodId: number; transactionId: number | null; note: string; recordedBy: number }): { id: number; number: string } {
  const number = nextNumber(sql, 'savings', entry.date)
  const id = sql.exec<{ id: number }>(`INSERT INTO schoolpay_savings (number, student_id, date, type, amount, method_id, transaction_id, note, recorded_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`, number, entry.studentId, entry.date, entry.type, entry.amount, entry.methodId, entry.transactionId, entry.note, entry.recordedBy).one().id
  return { id, number }
}

type Row = {
  id: number; number: string; date: string; type: SavingsType; amount: number; method_name: string; note: string; recorded_by: string | null
  transaction_id: number | null; transaction_number: string | null; voided_at: string | null; void_reason: string | null; created_at: string; recorder_id: number | null; printed: number
}
const SELECT = `SELECT v.id, v.number, v.date, v.type, v.amount, m.name AS method_name, v.note, u.username AS recorded_by, v.transaction_id,
  t.number AS transaction_number, v.voided_at, v.void_reason, v.created_at, v.recorded_by AS recorder_id, v.printed
  FROM schoolpay_savings v JOIN schoolpay_methods m ON m.id = v.method_id LEFT JOIN users u ON u.id = v.recorded_by
  LEFT JOIN schoolpay_transactions t ON t.id = v.transaction_id`

/** Entries oldest first with the running balance of the entries not voided, and whether `actor` may void each. */
export function ledger(sql: SqlStorage, actor: Actor, studentId: number): SavingsEntry[] {
  let balance = 0
  return sql.exec<Row>(`${SELECT} WHERE v.student_id = ? ORDER BY v.date, v.id`, studentId).toArray().map(row => {
    const voided = row.voided_at !== null
    if (!voided) balance += row.type === 'deposit' ? row.amount : -row.amount
    return {
      id: row.id, number: row.number, date: row.date, type: row.type, amount: row.amount, methodName: row.method_name, note: row.note, recordedBy: row.recorded_by,
      transactionId: row.transaction_id, transactionNumber: row.transaction_number, voided, voidReason: row.void_reason, createdAt: row.created_at, balance: voided ? null : balance, printed: row.printed,
      voidable: !voided && row.transaction_id === null && mayVoid(sql, actor, row.recorder_id, row.date),
    }
  })
}

/** A student's savings: balance and the entries of a period (`from`, `to`; all when absent), with the balance before it. */
export function studentSavings(sql: SqlStorage, userId: number, studentId: number, from: string | null, to: string | null): StudentSavings | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara', 'kasir')
  if (isError(actor)) return actor
  const student = studentById(sql, studentId)
  if (!student) return notFound('Siswa')
  const all = ledger(sql, actor, studentId)
  const before = all.filter(entry => from !== null && entry.date < from && !entry.voided)
  const opening = before.length ? before.at(-1)!.balance! : 0
  const entries = all.filter(entry => (from === null || entry.date >= from) && (to === null || entry.date <= to))
  return { student, balance: balanceOf(sql, studentId), opening, entries, school: schoolOf(sql) }
}

/** A deposit or withdrawal at the counter (cash or transfer). The bendahara may backdate; a kasir records today. */
export function recordSavings(sql: SqlStorage, userId: number, value: unknown): SavingsEntry | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara', 'kasir')
  if (isError(actor)) return actor
  const input = parseSavings(value)
  if (isError(input)) return input
  const student = studentById(sql, input.studentId)
  if (!student) return notFound('Siswa')
  const method = sql.exec<{ kind: string; active: number; name: string }>('SELECT kind, active, name FROM schoolpay_methods WHERE id = ?', input.methodId).toArray()[0]
  if (!method || method.active !== 1 || (method.kind !== 'cash' && method.kind !== 'transfer')) return invalid('Pilih metode tunai atau transfer yang aktif.')
  const date = dateFor(sql, actor, input.date)
  if (isError(date)) return date
  if (input.type === 'withdrawal') {
    const balance = balanceOf(sql, input.studentId)
    if (input.amount > balance) return conflict(`Saldo tabungan ${student.name} hanya Rp ${balance.toLocaleString('id-ID')}; penarikan tidak boleh melebihi saldo.`)
  }
  const { id } = insertEntry(sql, { studentId: input.studentId, date, type: input.type, amount: input.amount, methodId: input.methodId, transactionId: null, note: input.note, recordedBy: userId })
  if (input.type === 'withdrawal') writeAudit(sql, actor, { action: 'Tabungan ditarik', detail: { siswa: `${student.name} (${student.nis})`, jumlah: input.amount } })
  return ledger(sql, actor, input.studentId).find(entry => entry.id === id)!
}

/** The date of a new entry: today for a kasir; the bendahara may pick a past date, never a future one. */
export function dateFor(sql: SqlStorage, actor: Actor, requested: string | null): string | SchoolpayError {
  const now = today(sql)
  if (requested === null || requested === now) return now
  if (actor.role !== 'bendahara') return invalid('Kasir hanya mencatat dengan tanggal hari ini.')
  if (requested > now) return invalid('Tanggal tidak boleh setelah hari ini.')
  return requested
}

/** Who may void: the bendahara any; a kasir only what they recorded, dated today. */
export function mayVoid(sql: SqlStorage, actor: Actor, recordedBy: number | null, date: string): boolean {
  return actor.role === 'bendahara' || (recordedBy === actor.userId && date === today(sql))
}

/** `{ reason }`. A linked entry is voided with its transaction; the balance must stay at 0 or above. */
export function voidSavings(sql: SqlStorage, userId: number, id: number, value: unknown): SavingsEntry | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara', 'kasir')
  if (isError(actor)) return actor
  const row = sql.exec<{ student_id: number; type: SavingsType; amount: number; date: string; recorded_by: number | null; transaction_id: number | null; voided_at: string | null; number: string }>(
    'SELECT student_id, type, amount, date, recorded_by, transaction_id, voided_at, number FROM schoolpay_savings WHERE id = ?', id).toArray()[0]
  if (!row) return notFound('Catatan tabungan')
  if (!mayVoid(sql, actor, row.recorded_by, row.date)) return conflict('Kasir hanya bisa membatalkan catatan sendiri pada hari yang sama. Minta bendahara.')
  if (row.voided_at) return conflict('Catatan ini sudah dibatalkan.')
  if (row.transaction_id !== null) return conflict('Catatan ini bagian dari transaksi pembayaran; batalkan transaksinya.')
  const reason = text(asRecord(value)?.reason, 300)
  if (!reason) return invalid('Alasan pembatalan wajib diisi (paling banyak 300 karakter).')
  if (row.type === 'deposit' && balanceOf(sql, row.student_id) - row.amount < 0) return conflict('Setoran ini sudah terpakai; membatalkannya membuat saldo minus.')
  sql.exec("UPDATE schoolpay_savings SET voided_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), voided_by = ?, void_reason = ? WHERE id = ?", userId, reason, id)
  writeAudit(sql, actor, { action: 'Tabungan dibatalkan', detail: { nomor: row.number, jenis: row.type === 'deposit' ? 'setor' : 'tarik', jumlah: row.amount, alasan: reason } })
  return ledger(sql, actor, row.student_id).find(entry => entry.id === id)!
}

/** Marks a savings slip printed; returns how many times it was printed before. */
export function savingsPrinted(sql: SqlStorage, userId: number, id: number): { printed: number } | SchoolpayError {
  const actor = allow(sql, userId, 'bendahara', 'kasir')
  if (isError(actor)) return actor
  const row = sql.exec<{ printed: number }>('UPDATE schoolpay_savings SET printed = printed + 1 WHERE id = ? RETURNING printed', id).toArray()[0]
  return row ? { printed: row.printed - 1 } : notFound('Catatan tabungan')
}
