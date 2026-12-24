import { activeBranch, manager, reaches, scopeBranch, studentOf, type Actor } from './access'
import { writeAudit } from './audit'
import { applyBalance } from './balance'
import {
  asRecord, conflict, dateValue, invalid, isError, monthValue, notFound, parseEnroll, parseId,
  type AttachedDiscount, type BilledBefore, type BimbelError, type Discount, type Enrollment, type EnrollmentPause, type EnrollInput, type EnrollmentStatus, type EnrollResult, type PriceOffer, type PriceOffers, type StopResult,
} from './contract'
import { businessToday, roundingOf } from './defaults'
import { attach, activeDiscount } from './discounts'
import { issue, voidUnpaid, type Branch, type NewLine } from './invoices'
import { addMonths, draft, firstMonths, monthKey, periodsIn, priceIn, spreadDiscount, type Draft, type Plan } from './periods'
import { lotsOf, packsOf } from './packages'
import { closePauses } from './pauses'
import { payUpfront } from './payments'
import { planOf, priceFor } from './programs'
import { checkDebt, writeDebt } from './refills'
import { openVisitsOf } from './visits'

// Enrollments (SPEC 6.2): a student in a program, with the plan and the price of each fee copied. The price then stays,
// until an admin applies a new one (`Terapkan harga baru`).

// ---------- Enrolling ----------

/** An enrollment that passed every check and only has to be written. */
export type ReadyEnrollment = {
  programId: number; programName: string; startOn: string; today: string; notices: string[]
  fees: { itemId: number; category: string; plan: Plan; amount: number | null; discounts: Discount[]; drafts: Draft[] }[]
}

/**
 * Checks an enrollment and works out its fees and first invoices, without writing: registering a student and enrolling
 * them is all or nothing. Import passes `existing`: students who already attend owe no one-time fee, get their first
 * invoice from the next run and no first package.
 */
export function checkEnrollment(sql: SqlStorage, branch: Branch, grade: number, input: EnrollInput, existing = false): ReadyEnrollment | BimbelError {
  const program = sql.exec<{ id: number; name: string; branch_id: number | null; active: number }>('SELECT id, name, branch_id, active FROM bimbel_programs WHERE id = ?', input.programId).toArray()[0]
  if (!program || (program.branch_id !== null && program.branch_id !== branch.id)) return notFound('Program')
  if (program.active !== 1) return conflict('Program ini tidak menerima pendaftaran baru.')
  const items = sql.exec<{ id: number; name: string; category: string; plan_type: string; params: string; required: number }>(
    `SELECT id, name, category, plan_type, params, required FROM bimbel_fee_items WHERE program_id = ? AND active = 1 ORDER BY sort, id`, program.id).toArray()
  if (input.items.some(id => !items.some(item => item.id === id))) return invalid('Komponen biaya tidak valid.', { items: 'Komponen biaya tidak valid.' })
  const chosen = items.filter(item => (item.required === 1 || input.items.includes(item.id)) && !(existing && item.plan_type === 'one_time'))
  if (!chosen.length) return conflict('Program ini belum punya komponen biaya untuk siswa ini.')
  // A lesson takes a session or is billed as a visit, and one line bills it.
  const counting = chosen.filter(item => item.plan_type === 'credit' || item.plan_type === 'usage')
  if (counting.length > 1) {
    const message = counting.every(item => item.plan_type === 'credit') ? 'Pilih satu paket sesi saja.' : 'Pilih satu saja: paket sesi atau biaya per kedatangan.'
    return invalid(message, { items: message })
  }
  const discounts: { itemId: number; discount: Discount }[] = []
  for (const { itemId, discountId } of input.discounts) {
    if (!chosen.some(item => item.id === itemId && item.plan_type !== 'one_time')) return invalid('Diskon hanya untuk komponen yang dipilih, bukan biaya sekali bayar.', { discounts: 'Diskon hanya untuk komponen yang dipilih, bukan biaya sekali bayar.' })
    const discount = activeDiscount(sql, discountId)
    if (isError(discount)) return discount
    discounts.push({ itemId, discount })
  }
  const today = businessToday(sql)
  const rounding = roundingOf(sql)
  const months = existing ? [] : firstMonths(input.startOn, today)
  const fees = chosen.map((item) => {
    const plan = planOf(item)
    const amount = priceFor(sql, item.id, grade, monthKey(input.startOn))
    const given = discounts.filter(({ itemId }) => itemId === item.id).map(({ discount }) => discount)
    const copies = given.map(({ kind, value }) => ({ kind, value, validFrom: monthKey(input.startOn), validTo: null }))
    const drafts = amount === null ? [] : months.flatMap(month => periodsIn({ ...plan, name: item.name, amount, discounts: copies }, input.startOn, month, rounding)).map(period => draft({ ...period, amount: period.amount! }, today))
    return { itemId: item.id, name: item.name, category: item.category, plan, amount, discounts: given, drafts }
  })
  if (spreadDiscount(fees.flatMap(fee => fee.drafts), input.discount) > 0) return invalid('Diskon melebihi biaya pendaftaran.', { discount: 'Diskon melebihi biaya pendaftaran.' })
  const unpriced = fees.filter(fee => fee.amount === null).map(fee => fee.name)
  return {
    programId: program.id, programName: program.name, startOn: input.startOn, today, fees,
    notices: unpriced.length ? [`Harga belum diatur untuk ${unpriced.join(', ')}, jadi belum ditagih.`] : [],
  }
}

/** Writes a checked enrollment: the row, its fees and its first invoices. Returns the new ids. */
export function applyEnrollment(sql: SqlStorage, branch: Branch, studentId: number, ready: ReadyEnrollment): { id: number; invoiceIds: number[] } {
  const { id } = sql.exec<{ id: number }>('INSERT INTO bimbel_enrollments (student_id, program_id, branch_id, start_on) VALUES (?, ?, ?, ?) RETURNING id', studentId, ready.programId, branch.id, ready.startOn).one()
  const lines = ready.fees.flatMap((fee): NewLine[] => {
    const feeId = sql.exec<{ id: number }>('INSERT INTO bimbel_enrollment_fees (enrollment_id, fee_item_id, amount, plan_type, params) VALUES (?, ?, ?, ?, ?) RETURNING id',
      id, fee.itemId, fee.amount, fee.plan.planType, JSON.stringify(fee.plan.params)).one().id
    for (const discount of fee.discounts) attach(sql, feeId, discount, monthKey(ready.startOn), null)
    return fee.drafts.map(line => ({ ...line, feeId, category: fee.category }))
  })
  return { id, invoiceIds: issue(sql, branch, studentId, ready.today, lines) }
}

/** Writes a checked enrollment made by an admin, with the payment of what is due upfront when it was asked for. */
export function completeEnrollment(sql: SqlStorage, actor: Actor, branch: Branch, student: { id: number; name: string; parent_name: string }, input: EnrollInput, ready: ReadyEnrollment): EnrollResult {
  const { id, invoiceIds } = applyEnrollment(sql, branch, student.id, ready)
  const receipt = input.payNow ? payUpfront(sql, actor.userId, branch, student, invoiceIds, input.method) : null
  // After the payment, so the receipt is for the amount the form showed. Not while that is a transfer that waits: the
  // balance would pay what it was sent for.
  if (receipt?.number !== null) applyBalance(sql, { id: student.id, branch_id: branch.id }, invoiceIds)
  writeAudit(sql, actor, { action: 'Siswa ikut program', branchId: branch.id, detail: { enrollmentId: id, studentId: student.id, name: student.name, program: ready.programName, startOn: ready.startOn, discount: input.discount, discounts: ready.fees.flatMap(fee => fee.discounts.map(discount => discount.name)), receipt: receipt?.number } })
  return { id, invoices: invoiceIds.length, receipt, notices: ready.notices }
}

/** `{ programId, startOn, items, discount, payNow, method }`: enrolls a student who is already registered. */
export function enroll(sql: SqlStorage, userId: number, studentId: number, value: unknown): EnrollResult | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const student = studentOf(sql, actor, studentId)
  if (!student) return notFound('Siswa')
  const scope = activeBranch(sql, actor, student.branch_id)
  if (isError(scope)) return scope
  const input = parseEnroll(value, businessToday(sql))
  if (isError(input)) return input
  if (student.status !== 'aktif' || student.archived_at) return conflict('Hanya siswa aktif yang bisa didaftarkan ke program.')
  if (sql.exec("SELECT 1 FROM bimbel_enrollments WHERE student_id = ? AND program_id = ? AND status = 'aktif'", studentId, input.programId).toArray().length) return conflict('Siswa sudah terdaftar di program ini.')
  const ready = checkEnrollment(sql, scope.branch, student.grade, input)
  if (isError(ready)) return ready
  return completeEnrollment(sql, actor, scope.branch, student, input, ready)
}

// ---------- Reading ----------

type EnrollmentRow = { id: number; student_id: number; program_id: number; program_name: string; branch_id: number; start_on: string; end_on: string | null; status: EnrollmentStatus }
const ENROLLMENT = 'SELECT e.id, e.student_id, e.program_id, p.name AS program_name, e.branch_id, e.start_on, e.end_on, e.status FROM bimbel_enrollments e JOIN bimbel_programs p ON p.id = e.program_id'

/** A student's enrollments with their fees, active ones first. */
export function enrollmentsOf(sql: SqlStorage, studentId: number): Enrollment[] {
  const fees = sql.exec<{ id: number; enrollment_id: number; fee_item_id: number; name: string; amount: number | null; next_amount: number | null; next_from: string | null; plan_type: string; params: string; waived: number }>(
    `SELECT f.id, f.enrollment_id, f.fee_item_id, i.name, f.amount, f.next_amount, f.next_from, f.plan_type, f.params, f.waived
     FROM bimbel_enrollments e JOIN bimbel_enrollment_fees f ON f.enrollment_id = e.id JOIN bimbel_fee_items i ON i.id = f.fee_item_id WHERE e.student_id = ? ORDER BY i.sort, i.id`, studentId).toArray()
  const ofStudent = 'JOIN bimbel_enrollment_fees f ON f.enrollment_id = e.id'
  const discounts = sql.exec<AttachedDiscount & { feeId: number }>(`SELECT d.enrollment_fee_id AS feeId, d.id, d.discount_id AS discountId, d.name, d.kind, d.value, d.valid_from AS validFrom, d.valid_to AS validTo
    FROM bimbel_enrollments e ${ofStudent} JOIN bimbel_enrollment_fee_discounts d ON d.enrollment_fee_id = f.id WHERE e.student_id = ? ORDER BY d.valid_from, d.id`, studentId).toArray()
  const held = sql.exec<{ feeId: number; key: string }>(`SELECT l.enrollment_fee_id AS feeId, l.period_key AS key
    FROM bimbel_enrollments e ${ofStudent} JOIN bimbel_invoice_lines l ON l.enrollment_fee_id = f.id AND l.holds_period = 1 WHERE e.student_id = ?`, studentId).toArray()
  const pauses = sql.exec<EnrollmentPause & { enrollmentId: number }>('SELECT p.enrollment_id AS enrollmentId, p.from_on AS fromOn, p.to_on AS toOn FROM bimbel_enrollments e JOIN bimbel_enrollment_pauses p ON p.enrollment_id = e.id WHERE e.student_id = ? ORDER BY p.to_on IS NULL, p.from_on, p.id', studentId).toArray()
  const rows = sql.exec<EnrollmentRow>(`${ENROLLMENT} WHERE e.student_id = ? ORDER BY e.status <> 'aktif', e.start_on DESC, e.id DESC`, studentId).toArray()
  const packs = packsOf(sql, rows.map(row => row.id), false), { lots, debtSince } = lotsOf(sql, studentId), visits = openVisitsOf(sql, studentId)
  return rows.map(row => ({
    lots: lots.filter(lot => lot.enrollmentId === row.id).map(({ enrollmentId: _, ...lot }) => lot), debtSince: debtSince.get(row.id) ?? null, openVisits: visits.get(row.id) ?? null,
    id: row.id, programId: row.program_id, programName: row.program_name, startOn: row.start_on, endOn: row.end_on, status: row.status, pack: packs.get(row.id) ?? null,
    pauses: pauses.filter(pause => pause.enrollmentId === row.id).map(({ fromOn, toOn }) => ({ fromOn, toOn })),
    fees: fees.filter(fee => fee.enrollment_id === row.id).map(fee => ({ ...planOf(fee), id: fee.id, feeItemId: fee.fee_item_id, name: fee.name, amount: fee.amount, nextAmount: fee.next_amount, nextFrom: fee.next_from, waived: fee.waived === 1,
      discounts: discounts.filter(row => row.feeId === fee.id).map(({ feeId: _, ...discount }) => discount), held: held.filter(row => row.feeId === fee.id).map(row => row.key) })),
  }))
}

/** What the student's ended enrollments were billed for, by fee item: the enroll form warns before it is billed again. A package is simply bought again, and a visit is billed once. */
export function billedBefore(sql: SqlStorage, studentId: number): BilledBefore[] {
  const lines = sql.exec<{ fee_item_id: number; key: string; description: string; number: string; plan_type: string; params: string }>(
    `SELECT f.fee_item_id, l.period_key AS key, l.description, x.number, f.plan_type, f.params
     FROM bimbel_invoices x JOIN bimbel_invoice_lines l ON l.invoice_id = x.id JOIN bimbel_enrollment_fees f ON f.id = l.enrollment_fee_id JOIN bimbel_enrollments e ON e.id = f.enrollment_id
     WHERE x.student_id = ? AND x.voided_at IS NULL AND e.status <> 'aktif' AND f.plan_type NOT IN ('credit', 'usage') ORDER BY x.due_on, l.id`, studentId).toArray()
  // Before programs a registration fee was only a cash entry; the upgrade made fee item 2 of it (bimbel_0004_programs).
  const registration = sql.exec("SELECT 1 FROM bimbel_cash WHERE source = 'pendaftaran' AND source_id = ? AND voided_at IS NULL LIMIT 1", studentId).toArray().length > 0
  return [
    ...registration ? [{ feeItemId: 2, description: 'Pendaftaran', through: null, number: null }] : [],
    ...lines.map((line) => {
      const plan = planOf(line)
      return { feeItemId: line.fee_item_id, description: line.description, through: plan.planType === 'recurring' ? addMonths(line.key, plan.params.interval - 1) : null, number: line.number }
    }),
  ]
}

// ---------- Ending ----------

/**
 * Voids the unpaid invoices an ended enrollment no longer owes: recurring periods that start after the end and, with
 * `waive`, instalments. An invoice that was part paid or credited, or that also holds something else, stays and is named.
 */
function releaseInvoices(sql: SqlStorage, enrollment: EnrollmentRow, endOn: string, waive: boolean): Pick<StopResult, 'voided' | 'kept'> {
  const rows = sql.exec<{ id: number; number: string; total: number; owed: number; matched: number; lines: number }>(`SELECT x.id, x.number, x.total, x.owed, count(*) AS matched, (SELECT count(*) FROM bimbel_invoice_lines o WHERE o.invoice_id = x.id) AS lines
    FROM bimbel_enrollment_fees f JOIN bimbel_invoice_lines l ON l.enrollment_fee_id = f.id AND l.holds_period = 1 JOIN bimbel_invoices x ON x.id = l.invoice_id
    WHERE f.enrollment_id = ? AND x.voided_at IS NULL AND ((f.plan_type = 'recurring' AND max(l.period_key || '-01', ?) > ?) OR (? = 1 AND f.plan_type = 'installment'))
    GROUP BY x.id ORDER BY x.id`, enrollment.id, enrollment.start_on, endOn, waive ? 1 : 0).toArray()
  const free = rows.filter(row => row.owed === row.total && row.matched === row.lines)
  voidUnpaid(sql, free.map(row => row.id), `Program ${enrollment.program_name} berakhir`)
  return { voided: free.length, kept: rows.filter(row => row.owed > 0 && !free.includes(row)).map(row => row.number) }
}

const owedSessions = (sql: SqlStorage, enrollmentId: number) => sql.exec<{ n: number }>('SELECT count(*) AS n FROM bimbel_student_attendance WHERE enrollment_id = ? AND owed = 1', enrollmentId).one().n

/** Ends an active enrollment. Instalments stay owed, and go on, unless `waive`; owed sessions stay owed. */
function end(sql: SqlStorage, actor: Pick<Actor, 'userId' | 'username'>, row: EnrollmentRow, status: 'berhenti' | 'selesai', endOn: string, waive: boolean): StopResult {
  sql.exec('UPDATE bimbel_enrollments SET status = ?, end_on = ? WHERE id = ?', status, endOn, row.id)
  closePauses(sql, [row.id], endOn)
  if (waive) sql.exec("UPDATE bimbel_enrollment_fees SET waived = 1 WHERE enrollment_id = ? AND plan_type = 'installment'", row.id)
  const result = releaseInvoices(sql, row, endOn, waive)
  writeAudit(sql, actor, { action: status === 'selesai' ? 'Program selesai' : 'Program dihentikan', branchId: row.branch_id, detail: { enrollmentId: row.id, studentId: row.student_id, program: row.program_name, endOn, waive, voided: result.voided } })
  return { ...result, debt: owedSessions(sql, row.id), billed: null }
}

/** Ends every active enrollment of a student who leaves (`berhenti`) or graduates (`selesai`), as of today. */
export function endAll(sql: SqlStorage, actor: Pick<Actor, 'userId' | 'username'>, studentId: number, status: 'berhenti' | 'selesai', waive: boolean): StopResult {
  const today = businessToday(sql)
  const results = sql.exec<EnrollmentRow>(`${ENROLLMENT} WHERE e.student_id = ? AND e.status = 'aktif' ORDER BY e.id`, studentId).toArray().map(row => end(sql, actor, row, status, today, waive))
  return { voided: results.reduce((sum, result) => sum + result.voided, 0), kept: [...new Set(results.flatMap(result => result.kept))], debt: results.reduce((sum, result) => sum + result.debt, 0), billed: null }
}

/** `{ status, endOn, waive, debt }`: `Akhiri`. `debt` settles owed sessions in the same write (`settleDebt`); without it they stay. On an enrollment that already ended, only `waive` is left to do. */
export function stopEnrollment(sql: SqlStorage, userId: number, id: number, value: unknown): StopResult | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const row = sql.exec<EnrollmentRow>(`${ENROLLMENT} WHERE e.id = ?`, id).toArray()[0]
  if (!row || !reaches(actor, row.branch_id)) return notFound('Pendaftaran program')
  const input = asRecord(value)
  const waive = input?.waive === true
  if (row.status !== 'aktif') {
    const left = sql.exec("SELECT 1 FROM bimbel_enrollment_fees WHERE enrollment_id = ? AND plan_type = 'installment' AND waived = 0", id).toArray().length > 0
    return waive && left ? end(sql, actor, row, row.status, row.end_on ?? businessToday(sql), true) : conflict('Program ini sudah berakhir.')
  }
  const status = input?.status
  if (status !== 'berhenti' && status !== 'selesai') return invalid('Pilih berhenti atau selesai.', { status: 'Pilih berhenti atau selesai.' })
  const today = businessToday(sql)
  const endOn = input?.endOn === undefined || input.endOn === '' ? today : dateValue(input.endOn)
  // An enrollment that has not started yet may end before its start.
  if (!endOn || endOn > today || (endOn < row.start_on && row.start_on <= today)) return invalid('Tanggal berakhir harus antara tanggal mulai dan hari ini.', { endOn: 'Tanggal berakhir harus antara tanggal mulai dan hari ini.' })
  const choice = input?.debt == null ? null : checkDebt(sql, actor, id, input.debt)
  if (isError(choice)) return choice
  const result = end(sql, actor, row, status, endOn, waive)
  return choice ? { ...result, debt: 0, billed: writeDebt(sql, actor, id, choice) } : result
}

// ---------- Applying a new price ----------

type OfferRow = { id: number; fee_item_id: number; amount: number; next_amount: number | null; next_from: string | null; student_id: number; student_name: string; grade: number; branch_id: number; branch_name: string; program_name: string; fee_name: string }

/** Recurring fees of active enrollments whose price in `month` differs from the price list for the student's grade. */
function offers(sql: SqlStorage, branchId: number | null, month: string): (PriceOffer & { row: OfferRow })[] {
  const listed = new Map<string, number | null>()
  return sql.exec<OfferRow>(`SELECT f.id, f.fee_item_id, f.amount, f.next_amount, f.next_from, s.id AS student_id, s.name AS student_name, s.grade, e.branch_id, b.name AS branch_name, p.name AS program_name, i.name AS fee_name
    FROM bimbel_enrollments e JOIN bimbel_enrollment_fees f ON f.enrollment_id = e.id JOIN bimbel_students s ON s.id = e.student_id JOIN bimbel_branches b ON b.id = e.branch_id
      JOIN bimbel_programs p ON p.id = e.program_id JOIN bimbel_fee_items i ON i.id = f.fee_item_id
    WHERE e.status = 'aktif' AND s.archived_at IS NULL AND f.plan_type = 'recurring' AND f.amount IS NOT NULL ${branchId ? 'AND e.branch_id = ?' : ''}
    ORDER BY s.name COLLATE NOCASE, s.id, i.sort`, ...(branchId ? [branchId] : [])).toArray().flatMap((row) => {
    const key = `${row.fee_item_id}:${row.grade}`
    if (!listed.has(key)) listed.set(key, priceFor(sql, row.fee_item_id, row.grade, month))
    const newAmount = listed.get(key)!
    const oldAmount = priceIn({ amount: row.amount, nextAmount: row.next_amount, nextFrom: row.next_from }, month)!
    return newAmount === null || newAmount === oldAmount ? [] : [{ feeId: row.id, studentId: row.student_id, studentName: row.student_name, grade: row.grade, branchName: row.branch_name, programName: row.program_name, feeName: row.fee_name, oldAmount, newAmount, row }]
  })
}

export function listOffers(sql: SqlStorage, userId: number, branchId: number | null, bulan: string | null): PriceOffers | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const scope = scopeBranch(sql, actor, branchId, true)
  if (isError(scope)) return scope
  const month = monthValue(bulan) ?? monthKey(businessToday(sql))
  return { month, items: offers(sql, scope.branch?.id ?? null, month).map(({ row: _, ...offer }) => offer) }
}

/**
 * `{ month, feeIds }`: the picked fees take the list price from `month` on; earlier months, issued late or not, keep
 * theirs. One change is kept beside the base price, so a later one first makes the earlier change the base.
 */
export function applyOffers(sql: SqlStorage, userId: number, branchId: number | null, value: unknown): { applied: number; skipped: number } | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const scope = scopeBranch(sql, actor, branchId, true)
  if (isError(scope)) return scope
  const input = asRecord(value)
  const month = monthValue(input?.month)
  if (!month) return invalid('Pilih bulan mulai harga baru.', { month: 'Pilih bulan mulai harga baru.' })
  const ids = Array.isArray(input?.feeIds) ? input.feeIds.map(parseId) : []
  if (!ids.length || ids.length > 1000 || ids.includes(null)) return invalid('Pilih minimal satu siswa.')
  const picked = new Set(ids as number[])
  const chosen = offers(sql, scope.branch?.id ?? null, month).filter(offer => picked.has(offer.feeId))
  for (const { row, ...offer } of chosen) {
    const base = row.next_from !== null && row.next_from < month ? row.next_amount! : row.amount
    sql.exec('UPDATE bimbel_enrollment_fees SET amount = ?, next_amount = ?, next_from = ? WHERE id = ?', base, offer.newAmount, month, row.id)
    writeAudit(sql, actor, { action: 'Harga baru diterapkan', branchId: row.branch_id, detail: { feeId: row.id, student: offer.studentName, program: offer.programName, fee: offer.feeName, from: month, old: offer.oldAmount, new: offer.newAmount } })
  }
  return { applied: chosen.length, skipped: picked.size - chosen.length }
}
