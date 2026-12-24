import { activeBranch, manager, reaches, type Actor, type BranchRow } from './access'
import { writeAudit } from './audit'
import { applyBalance } from './balance'
import { asRecord, conflict, isError, notFound, type BimbelError, type RefillOffer, type RefillResult } from './contract'
import { businessToday } from './defaults'
import { discountsIn } from './discounts'
import { issue } from './invoices'
import { UNPAID, packsOf } from './packages'
import { draft, monthKey, packPeriod, type CreditParams, type Period } from './periods'
import { priceFor } from './programs'

// `Isi ulang paket` (SPEC 6.15): the next package of an enrollment, the same one as chosen at enrollment.

type FeeRow = {
  id: number; fee_item_id: number; amount: number | null; params: string; name: string; category: string; status: string; branch_id: number
  program: string; student_id: number; student_name: string; parent_name: string; grade: number; archived_at: string | null
}

type Ready = { actor: Actor; branch: BranchRow; fee: FeeRow; period: Period & { amount: number }; offer: RefillOffer }

/** What the next package would be, or why there is none. Writes nothing. */
function prepare(sql: SqlStorage, userId: number, enrollmentId: number): Ready | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const fee = sql.exec<FeeRow>(`SELECT f.id, f.fee_item_id, f.amount, f.params, i.name, i.category, e.status, e.branch_id, p.name AS program, s.id AS student_id, s.name AS student_name, s.parent_name, s.grade, s.archived_at
    FROM bimbel_enrollments e JOIN bimbel_enrollment_fees f ON f.enrollment_id = e.id AND f.plan_type = 'credit' JOIN bimbel_fee_items i ON i.id = f.fee_item_id
      JOIN bimbel_programs p ON p.id = e.program_id JOIN bimbel_students s ON s.id = e.student_id WHERE e.id = ?`, enrollmentId).toArray()[0]
  if (!fee || !reaches(actor, fee.branch_id)) return notFound('Paket sesi')
  const scope = activeBranch(sql, actor, fee.branch_id)
  if (isError(scope)) return scope
  if (fee.archived_at) return conflict('Siswa ini diarsipkan.')
  if (fee.status !== 'aktif') return conflict('Program ini sudah berakhir.')
  const today = businessToday(sql)
  const month = monthKey(today)
  const amount = fee.amount ?? priceFor(sql, fee.fee_item_id, fee.grade, month)
  if (amount === null) return conflict('Harga paket belum diatur.')
  // The highest number ever used, voided ones too. Read through the student's invoices: the index on a fee leaves released lines out.
  const { last } = sql.exec<{ last: number }>(`SELECT coalesce(max(CAST(substr(l.period_key, 7) AS INTEGER)), 0) AS last FROM bimbel_invoices x CROSS JOIN bimbel_invoice_lines l ON l.invoice_id = x.id
    WHERE x.student_id = ? AND l.enrollment_fee_id = ?`, fee.student_id, fee.id).one()
  const unpaid = sql.exec<{ id: number }>(`SELECT x.id FROM ${UNPAID} AND x.student_id = ? AND l.enrollment_fee_id = ? LIMIT 1`, fee.student_id, fee.id).toArray()[0]
  const params = JSON.parse(fee.params) as CreditParams
  const period = { ...packPeriod({ planType: 'credit', params, name: fee.name, amount, discounts: discountsIn(sql, month, fee.id).get(fee.id) }, last + 1, today), amount }
  const { left, debt } = packsOf(sql, [enrollmentId], false).get(enrollmentId)!
  return {
    actor, branch: scope.branch, fee, period, offer: {
      number: last + 1, studentId: fee.student_id, studentName: fee.student_name, parentName: fee.parent_name, programName: fee.program, description: period.description,
      amount: amount - period.discount, sessions: params.sessions, expiresDays: params.expiresDays, left, debt, unpaid: unpaid?.id ?? null,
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
  const ids = issue(sql, branch, fee.student_id, period.dueOn, [{ ...draft(period, period.dueOn), feeId: fee.id, category: fee.category }])
  applyBalance(sql, { id: fee.student_id, branch_id: branch.id }, ids)
  const invoice = sql.exec<{ id: number; number: string; owed: number }>('SELECT id, number, owed FROM bimbel_invoices WHERE id = ?', ids[0]!).one()
  writeAudit(sql, actor, { action: 'Paket diisi ulang', branchId: branch.id, detail: { studentId: fee.student_id, name: fee.student_name, program: fee.program, package: period.description, amount: offer.amount, number: invoice.number } })
  return { invoiceId: invoice.id, number: invoice.number, owed: invoice.owed }
}
