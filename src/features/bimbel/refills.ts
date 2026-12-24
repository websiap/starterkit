import { activeBranch, manager, reaches, type Actor, type BranchRow } from './access'
import { writeAudit } from './audit'
import { applyBalance } from './balance'
import { asRecord, conflict, isError, notFound, parseDebt, type BimbelError, type DebtInput, type DebtOffer, type RefillOffer, type RefillResult } from './contract'
import { businessToday, roundingOf } from './defaults'
import { discountsIn } from './discounts'
import { issue } from './invoices'
import { UNPAID, packsOf } from './packages'
import { draft, monthKey, packPeriod, type CreditParams, type Period } from './periods'
import { priceFor } from './programs'

// What is ordered for a session package after the first one (SPEC 6.15): `Isi ulang paket`, the next package of an
// enrollment, the same one as chosen at enrollment; and `Selesaikan hutang sesi`, for lessons owed when it has ended.

type FeeRow = {
  id: number; fee_item_id: number; amount: number | null; params: string; name: string; category: string; status: string; branch_id: number
  program: string; student_id: number; student_name: string; parent_name: string; grade: number; archived_at: string | null
}

/** The package fee of an enrollment within reach, or the 404. */
function packageFee(sql: SqlStorage, actor: Actor, enrollmentId: number): FeeRow | BimbelError {
  const fee = sql.exec<FeeRow>(`SELECT f.id, f.fee_item_id, f.amount, f.params, i.name, i.category, e.status, e.branch_id, p.name AS program, s.id AS student_id, s.name AS student_name, s.parent_name, s.grade, s.archived_at
    FROM bimbel_enrollments e JOIN bimbel_enrollment_fees f ON f.enrollment_id = e.id AND f.plan_type = 'credit' JOIN bimbel_fee_items i ON i.id = f.fee_item_id
      JOIN bimbel_programs p ON p.id = e.program_id JOIN bimbel_students s ON s.id = e.student_id WHERE e.id = ?`, enrollmentId).toArray()[0]
  return fee && reaches(actor, fee.branch_id) ? fee : notFound('Paket sesi')
}

const priceOf = (sql: SqlStorage, fee: FeeRow, today: string) => fee.amount ?? priceFor(sql, fee.fee_item_id, fee.grade, monthKey(today))

/** The highest number ever used, voided ones too. Read through the student's invoices: the index on a fee leaves released lines out. */
const lastNumber = (sql: SqlStorage, fee: FeeRow) => sql.exec<{ last: number }>(`SELECT coalesce(max(CAST(substr(l.period_key, 7) AS INTEGER)), 0) AS last FROM bimbel_invoices x CROSS JOIN bimbel_invoice_lines l ON l.invoice_id = x.id
  WHERE x.student_id = ? AND l.enrollment_fee_id = ?`, fee.student_id, fee.id).one().last

const unpaidOf = (sql: SqlStorage, fee: FeeRow) => sql.exec<{ id: number; number: string }>(`SELECT x.id, x.number FROM ${UNPAID} AND x.student_id = ? AND l.enrollment_fee_id = ? LIMIT 1`, fee.student_id, fee.id).toArray()[0] ?? null

/** Issues one package line, due today, and uses the balance on it. */
function order(sql: SqlStorage, branch: BranchRow, fee: FeeRow, period: Period & { amount: number }): RefillResult {
  const ids = issue(sql, branch, fee.student_id, period.dueOn, [{ ...draft(period, period.dueOn), feeId: fee.id, category: fee.category }])
  applyBalance(sql, { id: fee.student_id, branch_id: branch.id }, ids)
  const invoice = sql.exec<{ id: number; number: string; owed: number }>('SELECT id, number, owed FROM bimbel_invoices WHERE id = ?', ids[0]!).one()
  return { invoiceId: invoice.id, number: invoice.number, owed: invoice.owed }
}

// ---------- The next package ----------

type Ready = { actor: Actor; branch: BranchRow; fee: FeeRow; period: Period & { amount: number }; offer: RefillOffer }

/** What the next package would be, or why there is none. Writes nothing. */
function prepare(sql: SqlStorage, userId: number, enrollmentId: number): Ready | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const fee = packageFee(sql, actor, enrollmentId)
  if (isError(fee)) return fee
  const scope = activeBranch(sql, actor, fee.branch_id)
  if (isError(scope)) return scope
  if (fee.archived_at) return conflict('Siswa ini diarsipkan.')
  if (fee.status !== 'aktif') return conflict('Program ini sudah berakhir.')
  const today = businessToday(sql)
  const amount = priceOf(sql, fee, today)
  if (amount === null) return conflict('Harga paket belum diatur.')
  const number = lastNumber(sql, fee) + 1
  const params = JSON.parse(fee.params) as CreditParams
  const period = { ...packPeriod({ planType: 'credit', params, name: fee.name, amount, discounts: discountsIn(sql, monthKey(today), fee.id).get(fee.id) }, number, today), amount }
  const { left, debt } = packsOf(sql, [enrollmentId], false).get(enrollmentId)!
  return {
    actor, branch: scope.branch, fee, period, offer: {
      number, studentId: fee.student_id, studentName: fee.student_name, parentName: fee.parent_name, programName: fee.program, description: period.description,
      amount: amount - period.discount, sessions: params.sessions, expiresDays: params.expiresDays, left, debt, unpaid: unpaidOf(sql, fee)?.id ?? null,
    },
  }
}

export function refillOffer(sql: SqlStorage, userId: number, enrollmentId: number): RefillOffer | BimbelError {
  const ready = prepare(sql, userId, enrollmentId)
  return isError(ready) ? ready : ready.offer
}

/** `{ number }`, the one offered: a tap that is sent twice, or by two people, orders one package. It grants its sessions once it is paid. */
export function refill(sql: SqlStorage, userId: number, enrollmentId: number, value: unknown): RefillResult | BimbelError {
  const ready = prepare(sql, userId, enrollmentId)
  if (isError(ready)) return ready
  const { actor, branch, fee, period, offer } = ready
  if (offer.unpaid !== null) return conflict('Masih ada paket yang belum dibayar.')
  if (asRecord(value)?.number !== offer.number) return conflict('Paket ini sudah dipesan. Muat ulang halaman.')
  if (fee.amount === null) sql.exec('UPDATE bimbel_enrollment_fees SET amount = ? WHERE id = ?', period.amount, fee.id)
  const made = order(sql, branch, fee, period)
  writeAudit(sql, actor, { action: 'Paket diisi ulang', branchId: branch.id, detail: { studentId: fee.student_id, name: fee.student_name, program: fee.program, package: period.description, amount: offer.amount, number: made.number } })
  return made
}

// ---------- A debt when the enrollment has ended ----------

/** The number of owed sessions, and since when. */
const debtOf = (sql: SqlStorage, enrollmentId: number) => sql.exec<{ debt: number; since: string | null }>('SELECT count(*) AS debt, min(date) AS since FROM bimbel_student_attendance WHERE enrollment_id = ? AND owed = 1', enrollmentId).one()

/** A session of the package at its price, rounded down. The discount of the fee is for whole packages. */
function sessionPrice(sql: SqlStorage, fee: FeeRow, today: string): number | null {
  const amount = priceOf(sql, fee, today), rounding = roundingOf(sql)
  return amount === null ? null : Math.floor(amount / ((JSON.parse(fee.params) as CreditParams).sessions * rounding)) * rounding
}

/** What the dialogs show, also while the enrollment still runs: `Akhiri` asks the same. */
export function debtOffer(sql: SqlStorage, userId: number, enrollmentId: number): DebtOffer | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const fee = packageFee(sql, actor, enrollmentId)
  if (isError(fee)) return fee
  return {
    ...debtOf(sql, enrollmentId), studentName: fee.student_name, programName: fee.program, sessions: (JSON.parse(fee.params) as CreditParams).sessions,
    price: sessionPrice(sql, fee, businessToday(sql)), unpaid: unpaidOf(sql, fee)?.number ?? null,
  }
}

type Settling = { branch: BranchRow; fee: FeeRow; input: DebtInput; price: number }

/** Checks a choice for the debt as it is now, without writing. */
export function checkDebt(sql: SqlStorage, actor: Actor, enrollmentId: number, value: unknown): Settling | BimbelError {
  const fee = packageFee(sql, actor, enrollmentId)
  if (isError(fee)) return fee
  const scope = activeBranch(sql, actor, fee.branch_id)
  if (isError(scope)) return scope
  const input = parseDebt(value)
  if (isError(input)) return input
  if (fee.archived_at) return conflict('Siswa ini diarsipkan.')
  if (unpaidOf(sql, fee)) return conflict('Masih ada paket yang belum dibayar.')
  const { debt } = debtOf(sql, enrollmentId)
  if (!debt) return conflict('Tidak ada hutang sesi.')
  if (debt !== input.debt) return conflict('Jumlah hutang sesi sudah berubah. Muat ulang halaman.')
  const price = sessionPrice(sql, fee, businessToday(sql))
  if (price === null && input.way === 'tagih') return conflict('Harga paket belum diatur.')
  return { branch: scope.branch, fee, input, price: price ?? 0 }
}

/**
 * Writes a checked choice: one `topup-n` line whose sessions are exactly those owed. `hapus` discounts all of it, so the
 * invoice of Rp 0 covers the lessons at once. Null when ending the enrollment left no debt, because it closed a leave.
 */
export function writeDebt(sql: SqlStorage, actor: Actor, enrollmentId: number, { branch, fee, input, price }: Settling): RefillResult | null {
  const { debt } = debtOf(sql, enrollmentId)
  if (!debt) return null
  const amount = debt * price, drop = input.way === 'hapus'
  const made = order(sql, branch, fee, {
    key: `topup-${lastNumber(sql, fee) + 1}`, dueOn: businessToday(sql), amount, qty: debt, discount: drop ? amount : 0, sessions: debt, description: `Hutang ${debt} sesi${drop ? ' dihapus' : ''}, ${fee.name}`,
  })
  writeAudit(sql, actor, { action: drop ? 'Hutang sesi dihapus' : 'Hutang sesi ditagih', branchId: branch.id, detail: { studentId: fee.student_id, name: fee.student_name, program: fee.program, sessions: debt, amount, number: made.number, reason: input.reason || undefined } })
  return made
}

/** `{ way, debt, reason }`: `Selesaikan hutang sesi` of an enrollment that ended. While it runs the next package pays. */
export function settleDebt(sql: SqlStorage, userId: number, enrollmentId: number, value: unknown): RefillResult | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const ready = checkDebt(sql, actor, enrollmentId, value)
  if (isError(ready)) return ready
  if (ready.fee.status === 'aktif') return conflict('Program ini masih berjalan. Hutangnya dilunasi paket berikutnya.')
  return writeDebt(sql, actor, enrollmentId, ready)!
}
