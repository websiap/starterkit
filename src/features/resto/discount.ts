import { parseDiscount, type Bill, type RestoError } from './contract'
import { writeAudit } from './audit'
import { billRow, billSubtotal, conflict, loadBill } from './bills'
import { overLimit } from './charges'
import { outletCharges } from './outlet'
import { authorize, notFound } from './scope'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

// The one discount of an open bill. A supervisor or company admin gives any discount; a cashier only within the outlet's
// limit, which is kept with the discount so that settlement can check it again after lines change.

const closed = (status: string) => conflict('Diskon hanya bisa diubah selama pesanan belum dibayar.', { status })
const money = new Intl.NumberFormat('id-ID')

export function setDiscount(storage: Storage, userId: number, outletId: number, billId: number, value: unknown): { bill: Bill } | RestoError {
  const input = parseDiscount(value)
  if (!input) return { error: 'Diskon tidak valid: persen 1–100 atau rupiah bulat, dengan alasan maksimal 300 karakter.', status: 400 }
  return storage.transactionSync(() => {
    const sql = storage.sql
    const scope = authorize(sql, userId, { outletId }, 'cashier')
    if ('error' in scope) return scope
    const bill = billRow(sql, outletId, billId)
    if (!bill) return notFound
    if (bill.status !== 'OPEN') return closed(bill.status)
    let limit: number | null = null
    if (scope.role === 'cashier') {
      limit = outletCharges(sql, outletId).cashierDiscountPct
      if (!limit) return { error: 'Kasir tidak boleh memberi diskon di outlet ini. Minta supervisor.', status: 403 }
      if (overLimit(billSubtotal(sql, billId), input, limit)) return { error: `Diskon kasir paling banyak ${limit}%. Minta supervisor untuk diskon lebih besar.`, status: 403 }
    }
    sql.exec('UPDATE resto_bills SET discount_kind = ?, discount_value = ?, discount_reason = ?, discount_limit = ? WHERE id = ?', input.kind, input.value, input.reason, limit, billId)
    writeAudit(sql, { companyId: scope.companyId, outletId, actorUserId: userId, entity: 'bill', entityId: String(billId), action: 'bill.discount', reason: input.reason,
      detail: `${bill.number}: ${input.kind === 'PERCENT' ? `${input.value}%` : `Rp ${money.format(input.value)}`}` })
    return { bill: loadBill(sql, outletId, billId)! }
  })
}

export function removeDiscount(storage: Storage, userId: number, outletId: number, billId: number): { bill: Bill } | RestoError {
  return storage.transactionSync(() => {
    const sql = storage.sql
    const scope = authorize(sql, userId, { outletId }, 'cashier')
    if ('error' in scope) return scope
    const bill = billRow(sql, outletId, billId)
    if (!bill) return notFound
    if (bill.status !== 'OPEN') return closed(bill.status)
    const removed = sql.exec('UPDATE resto_bills SET discount_kind = NULL, discount_value = NULL, discount_reason = NULL, discount_limit = NULL WHERE id = ? AND discount_kind IS NOT NULL RETURNING id', billId).toArray()
    if (removed.length) writeAudit(sql, { companyId: scope.companyId, outletId, actorUserId: userId, entity: 'bill', entityId: String(billId), action: 'bill.discount_remove', detail: bill.number })
    return { bill: loadBill(sql, outletId, billId)! }
  })
}
