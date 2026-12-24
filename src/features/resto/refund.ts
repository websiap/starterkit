import { parseRefund, type Bill, type RestoError } from './contract'
import { writeAudit } from './audit'
import { billRow, conflict, loadBill } from './bills'
import { voidUndelivered } from './fulfillment'
import { authorize, notFound } from './scope'
import { localDate } from './time'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

// A full-bill refund (SPEC "Charges, discounts, and refunds"): once, by a supervisor or company admin. The sale and its
// receipt stay as they are; the refund is its own record, and its cash part leaves the drawer of the named open shift.

/** Refunds a paid bill. A retry with the same key and request returns the bill (`replayed`); another request with that key is a 409. */
export function refundBill(storage: Storage, userId: number, outletId: number, billId: number, value: unknown, now = new Date()): { bill: Bill; replayed?: true } | RestoError {
  const input = parseRefund(value)
  if (!input) return { error: 'Data refund tidak valid: isi kunci operasi dan alasan (maksimal 300 karakter).', status: 400 }
  return storage.transactionSync(() => {
    const sql = storage.sql
    const scope = authorize(sql, userId, { outletId }, 'supervisor')
    if ('error' in scope) return scope
    const bill = billRow(sql, outletId, billId)
    if (!bill) return notFound
    const payload = JSON.stringify({ billId, reason: input.reason, shiftId: input.shiftId })
    const earlier = sql.exec<{ kind: string; payload: string }>('SELECT kind, payload FROM resto_operations WHERE outlet_id = ? AND key = ?', outletId, input.key).toArray()[0]
    if (earlier) {
      if (earlier.kind !== 'bill.refund' || earlier.payload !== payload) return conflict('Kunci operasi ini sudah dipakai untuk permintaan yang berbeda.')
      return { bill: loadBill(sql, outletId, billId)!, replayed: true }
    }
    const sale = sql.exec<{ id: number; total: number; cash: number }>(`SELECT s.id, s.total, COALESCE((SELECT SUM(amount) FROM resto_payments WHERE settlement_id = s.id AND method = 'CASH'), 0) AS cash
      FROM resto_settlements s WHERE s.bill_id = ?`, billId).toArray()[0]
    if (!sale) return conflict('Hanya pesanan yang sudah lunas yang bisa direfund.', { status: bill.status })
    if (sql.exec('SELECT 1 FROM resto_refunds WHERE bill_id = ?', billId).toArray().length) return conflict('Pesanan ini sudah direfund.', { status: bill.status })
    if (!sale.total) return conflict('Pesanan bernilai Rp 0: tidak ada yang dikembalikan.', { status: bill.status })
    const shiftId = sale.cash ? input.shiftId : null
    if (sale.cash && !(shiftId !== null && sql.exec('SELECT 1 FROM resto_shifts WHERE id = ? AND outlet_id = ? AND closed_at IS NULL', shiftId, outletId).toArray().length)) {
      return conflict('Pilih shift yang masih terbuka untuk mengeluarkan uang tunai.', { status: bill.status })
    }
    const { timezone } = sql.exec<{ timezone: string }>('SELECT timezone FROM resto_outlets WHERE id = ?', outletId).one()
    sql.exec('INSERT INTO resto_refunds (bill_id, settlement_id, outlet_id, company_id, business_date, total, cash, shift_id, reason, refunded_by, refunded_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      billId, sale.id, outletId, scope.companyId, localDate(now, timezone), sale.total, sale.cash, shiftId, input.reason, userId, now.toISOString())
    sql.exec("INSERT INTO resto_operations (outlet_id, key, kind, payload, result) VALUES (?, ?, 'bill.refund', ?, ?)", outletId, input.key, payload, JSON.stringify({ billId }))
    writeAudit(sql, { companyId: scope.companyId, outletId, actorUserId: userId, entity: 'bill', entityId: String(billId), action: 'bill.refund', reason: input.reason, detail: `${bill.number}: ${sale.total}` })
    voidUndelivered(sql, { ...scope, outletId }, userId, billId, input.reason, now)
    return { bill: loadBill(sql, outletId, billId)! }
  })
}
