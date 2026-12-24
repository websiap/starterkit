import { parseSplit, type Bill, type RestoError } from './contract'
import { writeAudit } from './audit'
import { billRow, conflict, insertBill, loadBill, outletIsActive } from './bills'
import { authorize, notFound } from './scope'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

/**
 * Moves whole lines of an OPEN, unsettled bill to a new bill of the same outlet. The new bill takes the next number and
 * inherits service type and mode; it keeps the table unless `keepTable` is false. Lines keep their identity, snapshots,
 * station, and state, so no kitchen ticket is duplicated and no payment moves. A retry with the same `key` returns the
 * same result; the same key with another selection is a 409. Canceled and voided lines cannot be moved, and the source
 * must keep at least one active line.
 */
export function splitBill(storage: Storage, userId: number, outletId: number, billId: number, value: unknown, now = new Date()): { bill: Bill; source: Bill; replayed?: true } | RestoError {
  const input = parseSplit(value)
  if (!input) return { error: 'Data pisah pesanan tidak valid: isi kunci operasi dan pilih satu atau lebih item yang berbeda.', status: 400 }
  return storage.transactionSync(() => {
    const sql = storage.sql
    const scope = authorize(sql, userId, { outletId }, 'cashier')
    if ('error' in scope) return scope
    const source = billRow(sql, outletId, billId)
    if (!source) return notFound
    const payload = JSON.stringify({ billId, itemIds: [...input.itemIds].sort((a, b) => a - b), keepTable: input.keepTable })
    const earlier = sql.exec<{ kind: string; payload: string; result: string }>('SELECT kind, payload, result FROM resto_operations WHERE outlet_id = ? AND key = ?', outletId, input.key).toArray()[0]
    if (earlier) {
      if (earlier.kind !== 'bill.split' || earlier.payload !== payload) return conflict('Kunci operasi ini sudah dipakai untuk permintaan yang berbeda.')
      return { bill: loadBill(sql, outletId, (JSON.parse(earlier.result) as { billId: number }).billId)!, source: loadBill(sql, outletId, billId)!, replayed: true }
    }
    if (source.status !== 'OPEN') return conflict('Hanya pesanan yang masih terbuka dan belum dibayar yang bisa dipisah.', { status: source.status })
    if (!outletIsActive(sql, outletId)) return conflict('Outlet nonaktif tidak dapat membuat pesanan baru.')
    // A discount belongs to the whole bill; how to share it between two is nobody's decision to guess.
    if (sql.exec('SELECT 1 FROM resto_bills WHERE id = ? AND discount_kind IS NOT NULL', billId).toArray().length) return conflict('Hapus diskon dulu sebelum memisah pesanan.', { status: source.status })
    for (const id of input.itemIds) {
      const line = sql.exec<{ status: string }>('SELECT status FROM resto_bill_items WHERE id = ? AND bill_id = ?', id, billId).toArray()[0]
      if (!line) return notFound
      if (line.status === 'CANCELED' || line.status === 'VOID') return conflict('Item yang dibatalkan atau di-void tidak bisa dipindahkan.', { status: line.status })
    }
    const active = sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM resto_bill_items WHERE bill_id = ? AND status NOT IN ('CANCELED', 'VOID')", billId).one().n
    if (active - input.itemIds.length < 1) return conflict('Pesanan asal harus tetap punya minimal satu item aktif.')
    const created = insertBill(sql, { outletId, companyId: scope.companyId, userId, serviceType: source.service_type, serviceMode: source.service_mode, tableId: input.keepTable ? source.table_id : null, customerName: '', notes: '', now })
    for (const id of input.itemIds) sql.exec('UPDATE resto_bill_items SET bill_id = ? WHERE id = ? AND bill_id = ?', created.id, id, billId)
    sql.exec("INSERT INTO resto_operations (outlet_id, key, kind, payload, result) VALUES (?, ?, 'bill.split', ?, ?)", outletId, input.key, payload, JSON.stringify({ billId: created.id }))
    writeAudit(sql, { companyId: scope.companyId, outletId, actorUserId: userId, entity: 'bill', entityId: String(created.id), action: 'bill.split', detail: `${source.number} → ${created.number}: ${input.itemIds.length} item` })
    return { bill: loadBill(sql, outletId, created.id)!, source: loadBill(sql, outletId, billId)! }
  })
}
