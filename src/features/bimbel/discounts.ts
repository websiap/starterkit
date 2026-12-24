import { actorOf, allow, manager, reaches, type Actor } from './access'
import { writeAudit } from './audit'
import { businessToday } from './defaults'
import {
  conflict, discountText, invalid, isError, notFound, parseAttach, parseDiscount,
  type BimbelError, type Discount, type DiscountInput, type DiscountRow,
} from './contract'
import { monthKey, monthLabel, type FeeDiscount } from './periods'

// Discounts (SPEC 6.9). The central admin defines them; either admin attaches one to a fee of an enrollment for a range
// of months. Name, kind and value are copied, so a later change of the definition reaches no student. What a discount
// takes off is worked out in periods.ts when a period is issued; an issued invoice never changes.

type Row = Discount & { active: number }
const DISCOUNT = 'SELECT id, name, kind, value, active FROM bimbel_discounts'

function central(sql: SqlStorage, userId: number): Actor | BimbelError {
  const actor = actorOf(sql, userId)
  return allow(actor, 'pusat') ?? actor
}

// ---------- The list ----------

export function listDiscounts(sql: SqlStorage, userId: number): { items: DiscountRow[] } | BimbelError {
  const actor = central(sql, userId)
  if (isError(actor)) return actor
  const items = sql.exec<Row & { students: number }>(`SELECT d.id, d.name, d.kind, d.value, d.active, (SELECT count(DISTINCT e.student_id) FROM bimbel_enrollment_fee_discounts a
      JOIN bimbel_enrollment_fees f ON f.id = a.enrollment_fee_id JOIN bimbel_enrollments e ON e.id = f.enrollment_id
      WHERE a.discount_id = d.id AND e.status = 'aktif' AND (a.valid_to IS NULL OR a.valid_to >= ?)) AS students
    FROM bimbel_discounts d ORDER BY d.active DESC, d.name`, monthKey(businessToday(sql))).toArray()
  return { items: items.map(row => ({ ...row, active: row.active === 1 })) }
}

/** What both admins may pick from. */
export const activeDiscounts = (sql: SqlStorage): Discount[] => sql.exec<Discount>('SELECT id, name, kind, value FROM bimbel_discounts WHERE active = 1 ORDER BY name').toArray()

const nameTaken = (sql: SqlStorage, name: string, exceptId: number) => sql.exec('SELECT 1 FROM bimbel_discounts WHERE name = ? AND id <> ?', name, exceptId).toArray().length > 0
const detail = (id: number, input: DiscountInput) => ({ discountId: id, name: input.name, value: discountText(input), active: input.active })

export function createDiscount(sql: SqlStorage, userId: number, value: unknown): { id: number } | BimbelError {
  const actor = central(sql, userId)
  if (isError(actor)) return actor
  const input = parseDiscount(value)
  if (isError(input)) return input
  if (nameTaken(sql, input.name, 0)) return conflict('Nama diskon sudah dipakai.')
  const { id } = sql.exec<{ id: number }>('INSERT INTO bimbel_discounts (name, kind, value, active) VALUES (?, ?, ?, ?) RETURNING id', input.name, input.kind, input.value, input.active ? 1 : 0).one()
  writeAudit(sql, actor, { action: 'Diskon dibuat', detail: detail(id, input) })
  return { id }
}

/** Students who have the discount keep their copy. */
export function updateDiscount(sql: SqlStorage, userId: number, id: number, value: unknown): { id: number } | BimbelError {
  const actor = central(sql, userId)
  if (isError(actor)) return actor
  const current = sql.exec<Row>(`${DISCOUNT} WHERE id = ?`, id).toArray()[0]
  if (!current) return notFound('Diskon')
  const input = parseDiscount(value)
  if (isError(input)) return input
  if (nameTaken(sql, input.name, id)) return conflict('Nama diskon sudah dipakai.')
  sql.exec('UPDATE bimbel_discounts SET name = ?, kind = ?, value = ?, active = ? WHERE id = ?', input.name, input.kind, input.value, input.active ? 1 : 0, id)
  const switched = input.active !== (current.active === 1)
  writeAudit(sql, actor, { action: switched ? (input.active ? 'Diskon diaktifkan' : 'Diskon dinonaktifkan') : 'Diskon diubah', detail: { ...detail(id, input), before: `${current.name}, ${discountText(current)}` } })
  return { id }
}

// ---------- On an enrollment fee ----------

/** A discount that may still be given out. */
export function activeDiscount(sql: SqlStorage, id: number): Discount | BimbelError {
  const row = sql.exec<Row>(`${DISCOUNT} WHERE id = ?`, id).toArray()[0]
  if (!row) return notFound('Diskon')
  return row.active === 1 ? { id: row.id, name: row.name, kind: row.kind, value: row.value } : conflict('Diskon ini sudah nonaktif.')
}

/** Copies a discount onto a fee. The caller checked everything. */
export const attach = (sql: SqlStorage, feeId: number, discount: Discount, from: string, to: string | null) =>
  sql.exec<{ id: number }>('INSERT INTO bimbel_enrollment_fee_discounts (enrollment_fee_id, discount_id, name, kind, value, valid_from, valid_to) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id', feeId, discount.id, discount.name, discount.kind, discount.value, from, to).one().id

/** The discounts valid in a month, by enrollment fee; of one fee with `onlyFee`. */
export function discountsIn(sql: SqlStorage, month: string, onlyFee?: number): Map<number, FeeDiscount[]> {
  const result = new Map<number, FeeDiscount[]>()
  for (const { feeId, ...discount } of sql.exec<FeeDiscount & { feeId: number }>(`SELECT enrollment_fee_id AS feeId, kind, value, valid_from AS validFrom, valid_to AS validTo
    FROM bimbel_enrollment_fee_discounts WHERE valid_from <= ? AND (valid_to IS NULL OR valid_to >= ?) ${onlyFee ? 'AND enrollment_fee_id = ?' : ''}`, month, month, ...(onlyFee ? [onlyFee] : []))) result.set(feeId, [...result.get(feeId) ?? [], discount])
  return result
}

type FeeRow = { id: number; plan_type: string; fee_name: string; branch_id: number; status: string; student_id: number; student_name: string }
const FEE = `SELECT f.id, f.plan_type, i.name AS fee_name, e.branch_id, e.status, s.id AS student_id, s.name AS student_name FROM bimbel_enrollment_fees f
  JOIN bimbel_fee_items i ON i.id = f.fee_item_id JOIN bimbel_enrollments e ON e.id = f.enrollment_id JOIN bimbel_students s ON s.id = e.student_id WHERE f.id =`

/** `{ discountId, from, to }`: `Beri diskon`. */
export function attachDiscount(sql: SqlStorage, userId: number, feeId: number, value: unknown): { id: number } | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const fee = sql.exec<FeeRow>(`${FEE} ?`, feeId).toArray()[0]
  if (!fee || !reaches(actor, fee.branch_id)) return notFound('Biaya')
  const input = parseAttach(value)
  if (isError(input)) return input
  if (fee.status !== 'aktif') return conflict('Program ini sudah berakhir.')
  if (fee.plan_type === 'one_time') return invalid('Diskon tidak berlaku untuk biaya sekali bayar.')
  const discount = activeDiscount(sql, input.discountId)
  if (isError(discount)) return discount
  if (sql.exec("SELECT 1 FROM bimbel_enrollment_fee_discounts WHERE enrollment_fee_id = ? AND discount_id = ? AND valid_from <= ? AND coalesce(valid_to, '9999-12') >= ?", feeId, discount.id, input.to ?? '9999-12', input.from).toArray().length) return conflict('Diskon ini sudah terpasang di bulan yang sama.')
  const id = attach(sql, feeId, discount, input.from, input.to)
  writeAudit(sql, actor, { action: 'Diskon dipasang', branchId: fee.branch_id, detail: { id, studentId: fee.student_id, name: fee.student_name, fee: fee.fee_name, discount: `${discount.name}, ${discountText(discount)}`, from: input.from, to: input.to } })
  return { id }
}

/** `Akhiri`: this month is its last one. One that has not started is removed. `lastMonth` null: removed. */
export function endDiscount(sql: SqlStorage, userId: number, id: number): { lastMonth: string | null } | BimbelError {
  const actor = manager(sql, userId)
  if (isError(actor)) return actor
  const row = sql.exec<{ enrollment_fee_id: number; name: string; valid_from: string; valid_to: string | null }>('SELECT enrollment_fee_id, name, valid_from, valid_to FROM bimbel_enrollment_fee_discounts WHERE id = ?', id).toArray()[0]
  const fee = row && sql.exec<FeeRow>(`${FEE} ?`, row.enrollment_fee_id).one()
  if (!row || !fee || !reaches(actor, fee.branch_id)) return notFound('Diskon')
  const month = monthKey(businessToday(sql))
  if (row.valid_to !== null && row.valid_to <= month) return conflict(`Diskon ini sudah berakhir setelah ${monthLabel(row.valid_to)}.`)
  const lastMonth = row.valid_from > month ? null : month
  if (lastMonth) sql.exec('UPDATE bimbel_enrollment_fee_discounts SET valid_to = ? WHERE id = ?', lastMonth, id)
  else sql.exec('DELETE FROM bimbel_enrollment_fee_discounts WHERE id = ?', id)
  writeAudit(sql, actor, { action: 'Diskon diakhiri', branchId: fee.branch_id, detail: { id, studentId: fee.student_id, name: fee.student_name, fee: fee.fee_name, discount: row.name, lastMonth } })
  return { lastMonth }
}
