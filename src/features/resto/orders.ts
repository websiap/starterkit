import { parseEmpty, parseSettle, parseStartOrder, type Access, type Bill, type RestoError } from './contract'
import { writeAudit } from './audit'
import { billRow, conflict, insertBill, loadBill, outletIsActive } from './bills'
import { submitLines } from './fulfillment'
import { addLine } from './items'
import { atomically } from './atomic'
import { authorize, notFound } from './scope'
import { BAD_SETTLE, settleInside } from './settlement'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

// The one-screen cashier (SPEC "Cashier screen (rev 2)"). The first tap creates the bill with its first line; the
// cashier never picks prepaid or postpaid: Simpan makes the bill postpaid and sends it to the kitchen, Bayar on a bill
// with nothing sent yet makes it prepaid, settles, and sends in one transaction. The mode is fixed once a line is
// submitted or the bill is settled. Each composed action rolls back as a whole when a later part fails.

/** True once any line has gone past ADDED (canceled lines aside): the bill's mode can no longer change. */
const anySubmitted = (sql: SqlStorage, billId: number) =>
  sql.exec("SELECT 1 FROM resto_bill_items WHERE bill_id = ? AND status NOT IN ('ADDED', 'CANCELED') LIMIT 1", billId).toArray().length > 0

/** Sets the mode of an OPEN bill with nothing submitted, audited when it changes. */
function setMode(sql: SqlStorage, scope: Access & { outletId: number }, userId: number, bill: NonNullable<ReturnType<typeof billRow>>, mode: 'PREPAID' | 'POSTPAID') {
  if (bill.service_mode === mode) return
  sql.exec('UPDATE resto_bills SET service_mode = ? WHERE id = ?', mode, bill.id)
  writeAudit(sql, { companyId: scope.companyId, outletId: scope.outletId, actorUserId: userId, entity: 'bill', entityId: String(bill.id), action: 'bill.mode', detail: `${bill.number}: ${mode}` })
}

/**
 * The first tap: a new bill with its first line, all or nothing. Idempotent by operation key: a retried tap returns
 * the same bill (`replayed`) without adding the line again; the key with another request is a 409.
 */
export function startOrder(storage: Storage, userId: number, outletId: number, value: unknown, now = new Date()): { bill: Bill; replayed?: true } | RestoError {
  const input = parseStartOrder(value)
  if (!input) return { error: 'Data pesanan tidak valid: isi kunci operasi, jenis layanan, meja hanya untuk makan di tempat, dan item pertama.', status: 400 }
  return atomically(storage, () => {
    const sql = storage.sql
    const scope = authorize(sql, userId, { outletId }, 'cashier')
    if ('error' in scope) return scope
    const { bill, item } = input
    const payload = JSON.stringify({ serviceType: bill.serviceType, tableId: bill.tableId, customerName: bill.customerName, item })
    const earlier = sql.exec<{ kind: string; payload: string; result: string }>('SELECT kind, payload, result FROM resto_operations WHERE outlet_id = ? AND key = ?', outletId, bill.key).toArray()[0]
    if (earlier) {
      if (earlier.kind !== 'order.start' || earlier.payload !== payload) return conflict('Kunci operasi ini sudah dipakai untuk permintaan yang berbeda.')
      return { bill: loadBill(sql, outletId, (JSON.parse(earlier.result) as { billId: number }).billId)!, replayed: true as const }
    }
    if (!outletIsActive(sql, outletId)) return conflict('Outlet nonaktif tidak dapat membuat pesanan baru.')
    if (bill.tableId !== null) {
      const table = sql.exec<{ active: number }>('SELECT active FROM resto_tables WHERE id = ? AND outlet_id = ?', bill.tableId, outletId).toArray()[0]
      if (!table) return notFound
      if (!table.active) return conflict('Meja ini sudah diarsipkan.')
    }
    const created = insertBill(sql, { outletId, companyId: scope.companyId, userId, ...bill, now })
    const added = addLine(sql, scope, userId, outletId, created.id, item)
    if ('error' in added) return added // rolls the new bill back too
    sql.exec("INSERT INTO resto_operations (outlet_id, key, kind, payload, result) VALUES (?, ?, 'order.start', ?, ?)", outletId, bill.key, payload, JSON.stringify({ billId: created.id }))
    writeAudit(sql, { companyId: scope.companyId, outletId, actorUserId: userId, entity: 'bill', entityId: String(created.id), action: 'bill.create', detail: created.number })
    return added
  })
}

/** Simpan: the bill becomes postpaid (if nothing was submitted yet) and its new lines go to the kitchen. A retry finds nothing new: 409. */
export function saveOrder(storage: Storage, userId: number, outletId: number, billId: number, value: unknown, now = new Date()): { bill: Bill } | RestoError {
  if (!parseEmpty(value)) return { error: 'Permintaan tidak valid.', status: 400 }
  return atomically(storage, () => {
    const sql = storage.sql
    const access = authorize(sql, userId, { outletId }, 'cashier')
    if ('error' in access) return access
    const scope = { ...access, outletId }
    const bill = billRow(sql, outletId, billId)
    if (!bill) return notFound
    if (bill.status !== 'OPEN') return conflict('Pesanan ini sudah tidak terbuka. Catat sebagai pesanan baru.', { status: bill.status })
    if (!anySubmitted(sql, billId)) setMode(sql, scope, userId, bill, 'POSTPAID')
    else if (bill.service_mode === 'PREPAID') return conflict('Pesanan bayar di depan harus lunas sebelum dikirim ke dapur.', { status: bill.status })
    const sent = submitLines(sql, scope, userId, billId, now)
    return 'error' in sent ? sent : { bill: loadBill(sql, outletId, billId)! }
  })
}

/**
 * Bayar: settles the bill and sends its new lines in one transaction. With nothing submitted yet the bill becomes
 * prepaid first; otherwise it stays postpaid. If sending fails (an archived station, say), the settlement is undone
 * too. A retry with the same operation key returns the settled bill without sending again.
 */
export function payOrder(storage: Storage, userId: number, outletId: number, billId: number, value: unknown, now = new Date()): { bill: Bill; replayed?: true } | RestoError {
  const input = parseSettle(value)
  if (!input) return BAD_SETTLE
  return atomically(storage, () => {
    const sql = storage.sql
    const access = authorize(sql, userId, { outletId }, 'cashier')
    if ('error' in access) return access
    const scope = { ...access, outletId }
    const bill = billRow(sql, outletId, billId)
    if (!bill) return notFound
    const replay = sql.exec<{ kind: string }>('SELECT kind FROM resto_operations WHERE outlet_id = ? AND key = ?', outletId, input.key).toArray()[0]
    if (replay) return settleInside(sql, scope, userId, outletId, billId, input, now) // returns the original, or the 409 for another request
    if (bill.status === 'OPEN') {
      if (!anySubmitted(sql, billId)) setMode(sql, scope, userId, bill, 'PREPAID')
      else if (bill.service_mode === 'PREPAID') return conflict('Status pesanan tidak konsisten.', { status: bill.status })
    }
    const settled = settleInside(sql, scope, userId, outletId, billId, input, now)
    if ('error' in settled) return settled
    const waiting = sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM resto_bill_items WHERE bill_id = ? AND status = 'ADDED'", billId).one().n
    if (waiting) {
      const sent = submitLines(sql, scope, userId, billId, now)
      if ('error' in sent) return sent
    }
    return { bill: loadBill(sql, outletId, billId)! }
  })
}
