import { parseEmpty, type Bill, type BillStatus, type OccupiedTable, type RestoError, type ServiceType } from './contract'
import { writeAudit, type Via } from './audit'
import { billRow, conflict, loadBill } from './bills'
import { authorize, notFound } from './scope'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

// Operational closure: a settled bill whose counted lines are all delivered is closed, by a cashier-level role one bill
// at a time, or by a waiter through releasing the table, which closes every bill at the table together or none.
// Closure records actor and time and never changes sale values. No operation key: a retry gets a 409 with the state.

const UNDELIVERED = "SELECT COUNT(*) FROM resto_bill_items i WHERE i.bill_id = b.id AND i.status NOT IN ('DELIVERED', 'CANCELED', 'VOID')"

const state = (status: BillStatus, closed: boolean, undelivered: number) => ({ status, closed, undelivered })

/** Closes one bill: settled, every counted line delivered, not closed yet. */
export function closeBill(storage: Storage, userId: number, outletId: number, billId: number, value: unknown, now = new Date()): { bill: Bill } | RestoError {
  if (!parseEmpty(value)) return { error: 'Permintaan tidak valid.', status: 400 }
  return storage.transactionSync(() => {
    const sql = storage.sql
    const scope = authorize(sql, userId, { outletId }, 'cashier')
    if ('error' in scope) return scope
    const bill = billRow(sql, outletId, billId)
    if (!bill) return notFound
    const undelivered = sql.exec<{ n: number }>(`SELECT (${UNDELIVERED}) AS n FROM resto_bills b WHERE b.id = ?`, billId).one().n
    const current = state(bill.status, bill.closed_at !== null, undelivered)
    if (bill.closed_at !== null) return conflict('Pesanan ini sudah ditutup.', current)
    if (bill.status !== 'PAID') return conflict('Pesanan harus lunas sebelum ditutup.', current)
    if (undelivered) return conflict(`Masih ada ${undelivered} item yang belum diantar.`, current)
    if (!sql.exec("UPDATE resto_bills SET closed_by = ?, closed_at = ? WHERE id = ? AND status = 'PAID' AND closed_at IS NULL RETURNING id", userId, now.toISOString(), billId).toArray().length) return conflict('Bill ini sudah ditutup.', current)
    writeAudit(sql, { companyId: scope.companyId, outletId, actorUserId: userId, entity: 'bill', entityId: String(billId), action: 'bill.close', detail: bill.number })
    return { bill: loadBill(sql, outletId, billId)! }
  })
}

/**
 * Automatic closure (outlet option "Tutup otomatis"): called inside the transaction of a settlement, delivery, or void,
 * it closes the bill when that write made it eligible, with that write's actor and time. Does nothing otherwise.
 */
export function closeIfDone(sql: SqlStorage, companyId: number, outletId: number, userId: number, billId: number, now: Date, via?: Via): boolean {
  const bill = sql.exec<{ number: string; n: number }>(`SELECT b.number, (${UNDELIVERED}) AS n FROM resto_bills b
    WHERE b.id = ? AND b.outlet_id = ? AND b.status = 'PAID' AND b.closed_at IS NULL`, billId, outletId).toArray()[0]
  if (!bill || bill.n) return false
  sql.exec('UPDATE resto_bills SET closed_by = ?, closed_at = ? WHERE id = ?', userId, now.toISOString(), billId)
  writeAudit(sql, { companyId, outletId, actorUserId: userId, entity: 'bill', entityId: String(billId), action: 'bill.close', detail: `${bill.number} (otomatis)`, via })
  return true
}

type Row = { id: number; number: string; status: BillStatus; service_type: ServiceType; customer_name: string; table_id: number; label: string; area: string; undelivered: number }
// `+b.table_id` keeps SQLite off the table index, which holds every bill the table ever had; the active-bills index is short.
const tableBills = (sql: SqlStorage, outletId: number, tableId?: number) => sql.exec<Row>(
  `SELECT b.id, b.number, b.status, b.service_type, b.customer_name, b.table_id, t.label, t.area, (${UNDELIVERED}) AS undelivered
    FROM resto_bills b JOIN resto_tables t ON t.id = b.table_id
    WHERE b.outlet_id = ? AND b.status IN ('OPEN', 'PAID') AND b.closed_at IS NULL${tableId === undefined ? '' : ' AND +b.table_id = ?'}
    ORDER BY t.label COLLATE NOCASE, b.id`, ...(tableId === undefined ? [outletId] : [outletId, tableId])).toArray()

/** What keeps a bill from closing, in words; null when it is ready. */
const blocker = (b: Row): string | null => b.status !== 'PAID' ? `${b.number}: belum dibayar` : b.undelivered ? `${b.number}: ${b.undelivered} item belum diantar` : null

/** Tables of one outlet that still have unclosed bills, with blockers. Shared by waiter staff and paired waiter screens. */
export function occupiedTablesForOutlet(sql: SqlStorage, outletId: number): OccupiedTable[] {
  const tables = new Map<number, OccupiedTable>()
  for (const b of tableBills(sql, outletId)) {
    let table = tables.get(b.table_id)
    if (!table) tables.set(b.table_id, table = { id: b.table_id, label: b.label, area: b.area, canRelease: true, blockers: [], bills: [] })
    table.bills.push({ id: b.id, number: b.number, status: b.status, serviceType: b.service_type, customerName: b.customer_name })
    const why = blocker(b)
    if (why) { table.canRelease = false; table.blockers.push(why) }
  }
  return [...tables.values()]
}

/** Tables that still have unclosed bills, with what blocks each from being released. For waiters and cashier-level roles. */
export function occupiedTables(sql: SqlStorage, userId: number, outletId: number): { tables: OccupiedTable[] } | RestoError {
  const scope = authorize(sql, userId, { outletId }, 'waiter', 'cashier')
  if ('error' in scope) return scope
  return { tables: occupiedTablesForOutlet(sql, outletId) }
}

/** Releases a table inside an active transaction, closing every settled & delivered bill at it. */
export function releaseTableInside(sql: SqlStorage, companyId: number, outletId: number, actorUserId: number, tableId: number, now = new Date(), via?: Via): { closed: { id: number; number: string }[] } | RestoError {
  const table = sql.exec<{ label: string }>('SELECT label FROM resto_tables WHERE id = ? AND outlet_id = ?', tableId, outletId).toArray()[0]
  if (!table) return notFound
  const bills = tableBills(sql, outletId, tableId)
  if (!bills.length) return conflict('Meja ini sudah kosong.', { blockers: [] })
  const blockers = bills.map(blocker).filter((why): why is string => why !== null)
  if (blockers.length) return conflict(`Meja belum bisa dilepas: ${blockers.join('; ')}.`, { blockers })
  const at = now.toISOString()
  for (const b of bills) {
    if (!sql.exec("UPDATE resto_bills SET closed_by = ?, closed_at = ? WHERE id = ? AND status = 'PAID' AND closed_at IS NULL RETURNING id", actorUserId, at, b.id).toArray().length) return conflict('Bill berubah saat meja dilepas. Muat ulang.')
    writeAudit(sql, { companyId, outletId, actorUserId, entity: 'bill', entityId: String(b.id), action: 'bill.close', detail: `${b.number} (lepas meja ${table.label})`, via })
  }
  writeAudit(sql, { companyId, outletId, actorUserId, entity: 'table', entityId: String(tableId), action: 'table.release', detail: `${table.label}: ${bills.map(b => b.number).join(', ')}`, via })
  return { closed: bills.map(b => ({ id: b.id, number: b.number })) }
}

/** Closes every bill at the table, recording the releasing actor, or changes nothing and says what remains. */
export function releaseTable(storage: Storage, userId: number, outletId: number, tableId: number, value: unknown, now = new Date()): { closed: { id: number; number: string }[] } | RestoError {
  if (!parseEmpty(value)) return { error: 'Permintaan tidak valid.', status: 400 }
  return storage.transactionSync(() => {
    const sql = storage.sql
    const scope = authorize(sql, userId, { outletId }, 'waiter', 'cashier')
    if ('error' in scope) return scope
    return releaseTableInside(sql, scope.companyId, outletId, userId, tableId, now)
  })
}
