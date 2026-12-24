import { parseBillEdit, parseNewBill, parseReason, type Bill, type BillDiscount, type ChargeRates, type Charges, type DiscountKind, type Refund, type Settlement, type BillItem, type BillStatus, type BillSummary, type ItemStatus, type RestoError } from './contract'
import { computeCharges } from './charges'
import { outletCharges } from './outlet'
import { writeAudit } from './audit'
import { authorize, notFound } from './scope'
import { localDate } from './time'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

// Bills of one outlet: creation with a daily number and an operation key, reading, table assignment, and cancellation.
// Items live in items.ts. Cashiers, supervisors, and company admins operate bills; every query is scoped by the outlet in
// the URL, so a bill or item id of another outlet or company behaves like an unknown id (404). State preconditions
// (status OPEN, item ADDED) are checked inside the same transaction as the write and answer 409 with the current state.

export const conflict = (error: string, current?: unknown): RestoError => ({ error, status: 409, current })

// SQL for the total of the lines that count (not canceled, not voided): (unit price + modifier prices) x quantity.
const LINE = `(i.unit_price + COALESCE((SELECT SUM(m.price) FROM resto_bill_item_modifiers m WHERE m.item_id = i.id), 0)) * i.qty`
const SUMMARY = `SELECT b.id, b.number, b.business_date, b.status, b.service_type, b.service_mode, b.table_id, t.label AS table_label,
    b.customer_name, b.notes, b.created_at, u.username AS created_by_name, b.closed_at, b.canceled_at, b.cancel_reason,
    (SELECT s.total FROM resto_settlements s WHERE s.bill_id = b.id) AS settled_total,
    COALESCE((SELECT SUM(${LINE}) FROM resto_bill_items i WHERE i.bill_id = b.id AND i.status NOT IN ('CANCELED', 'VOID')), 0) AS subtotal,
    b.discount_kind, b.discount_value, b.discount_reason,
    (SELECT COUNT(*) FROM resto_bill_items i WHERE i.bill_id = b.id AND i.status NOT IN ('CANCELED', 'VOID')) AS item_count
  FROM resto_bills b
  LEFT JOIN resto_tables t ON t.id = b.table_id
  JOIN users u ON u.id = b.created_by`

type SummaryRow = {
  id: number; number: string; business_date: string; status: BillStatus; service_type: BillSummary['serviceType']; service_mode: BillSummary['serviceMode']
  table_id: number | null; table_label: string | null; customer_name: string; notes: string; created_at: string; created_by_name: string
  closed_at: string | null; canceled_at: string | null; cancel_reason: string | null; settled_total: number | null; subtotal: number; item_count: number
  discount_kind: DiscountKind | null; discount_value: number | null; discount_reason: string | null
}
const discountOf = (r: Pick<SummaryRow, 'discount_kind' | 'discount_value' | 'discount_reason'>): BillDiscount | null =>
  r.discount_kind ? { kind: r.discount_kind, value: r.discount_value!, reason: r.discount_reason! } : null
/** What an open bill comes to under the outlet's charges now. */
const openCharges = (r: SummaryRow, rates: ChargeRates): Charges => computeCharges(r.subtotal, r.service_type, rates, discountOf(r))
const summary = (rates: ChargeRates) => (r: SummaryRow): BillSummary => ({
  id: r.id, number: r.number, businessDate: r.business_date, status: r.status, serviceType: r.service_type, serviceMode: r.service_mode,
  tableId: r.table_id, tableLabel: r.table_label, customerName: r.customer_name, notes: r.notes, createdAt: r.created_at, createdByName: r.created_by_name,
  closedAt: r.closed_at, canceledAt: r.canceled_at, cancelReason: r.cancel_reason, total: r.settled_total ?? openCharges(r, rates).total, itemCount: r.item_count,
})

type ItemRow = {
  id: number; product_id: number; product_name: string; unit_price: number; qty: number; note: string; station_id: number | null; station_name: string | null
  skip_kitchen: number; status: ItemStatus; status_reason: string | null; sent_at: string | null; status_changed_at: string | null
}

/** The bill with its lines, or null when it does not exist in this outlet. */
export function loadBill(sql: SqlStorage, outletId: number, billId: number): Bill | null {
  const row = sql.exec<SummaryRow>(`${SUMMARY} WHERE b.id = ? AND b.outlet_id = ?`, billId, outletId).toArray()[0]
  if (!row) return null
  const mods = sql.exec<{ item_id: number; modifier_id: number; name: string; price: number }>(
    'SELECT m.item_id, m.modifier_id, m.name, m.price FROM resto_bill_item_modifiers m JOIN resto_bill_items i ON i.id = m.item_id WHERE i.bill_id = ? ORDER BY m.item_id, m.modifier_id', billId).toArray()
  const items = sql.exec<ItemRow>(
    `SELECT id, product_id, product_name, unit_price, qty, note, station_id, station_name, skip_kitchen, status, status_reason, sent_at, status_changed_at FROM resto_bill_items WHERE bill_id = ? ORDER BY id`, billId).toArray()
    .map((i): BillItem => {
      const modifiers = mods.filter(m => m.item_id === i.id).map(m => ({ modifierId: m.modifier_id, name: m.name, price: m.price }))
      return {
        id: i.id, productId: i.product_id, name: i.product_name, unitPrice: i.unit_price, qty: i.qty, note: i.note, stationId: i.station_id, stationName: i.station_name,
        skipKitchen: i.skip_kitchen === 1, status: i.status, statusReason: i.status_reason, sentAt: i.sent_at, statusChangedAt: i.status_changed_at, modifiers,
        lineTotal: (i.unit_price + modifiers.reduce((sum, m) => sum + m.price, 0)) * i.qty,
      }
    })
  const rates = outletCharges(sql, outletId)
  const settlement = loadSettlement(sql, billId)
  return {
    ...summary(rates)(row), items, settlement, discount: discountOf(row), refund: loadRefund(sql, billId),
    charges: settlement ? settledCharges(sql, billId) : openCharges(row, rates),
    rates: { serviceBps: rates.serviceBps, taxBps: rates.taxBps, rounding: rates.rounding },
  }
}

export function loadRefund(sql: SqlStorage, billId: number): Refund | null {
  return sql.exec<Refund>('SELECT r.refunded_at AS at, u.username AS byName, r.reason, r.total, r.cash FROM resto_refunds r JOIN users u ON u.id = r.refunded_by WHERE r.bill_id = ?', billId).toArray()[0] ?? null
}

/** The components fixed at settlement. The bill must be settled. */
export function settledCharges(sql: SqlStorage, billId: number): Charges {
  return sql.exec<Charges>('SELECT COALESCE(subtotal, total) AS subtotal, discount, service, tax, rounding, total FROM resto_settlements WHERE bill_id = ?', billId).one()
}

/** The settlement of a bill with its allocations, or null while the bill is unpaid. */
export function loadSettlement(sql: SqlStorage, billId: number): Settlement | null {
  const s = sql.exec<{ id: number; settled_at: string; username: string; business_date: string; total: number; cash_tendered: number | null; cash_change: number | null }>(
    'SELECT s.id, s.settled_at, u.username, s.business_date, s.total, s.cash_tendered, s.cash_change FROM resto_settlements s JOIN users u ON u.id = s.settled_by WHERE s.bill_id = ?', billId).toArray()[0]
  if (!s) return null
  const payments = sql.exec<{ method: Settlement['payments'][number]['method']; amount: number; reference: string | null }>('SELECT method, amount, reference FROM resto_payments WHERE settlement_id = ? ORDER BY id', s.id).toArray()
  return { settledAt: s.settled_at, settledByName: s.username, businessDate: s.business_date, total: s.total, cashTendered: s.cash_tendered, cashChange: s.cash_change, payments }
}

/** Sum of the lines that count (not canceled, not voided) of a bill: (unit price + modifier prices) x quantity. */
export const billSubtotal = (sql: SqlStorage, billId: number): number =>
  sql.exec<{ total: number }>(`SELECT COALESCE(SUM(${LINE}), 0) AS total FROM resto_bill_items i WHERE i.bill_id = ? AND i.status NOT IN ('CANCELED', 'VOID')`, billId).one().total

/** Bills still on the floor: not canceled and not operationally closed, newest first. Cashier-level roles read them. The statuses are listed (not `<> 'CANCELED'`) so the index reaches `closed_at` and skips closed bills. */
export function listBills(sql: SqlStorage, userId: number, outletId: number): { bills: BillSummary[] } | RestoError {
  const scope = authorize(sql, userId, { outletId }, 'cashier')
  if ('error' in scope) return scope
  return { bills: sql.exec<SummaryRow>(`${SUMMARY} WHERE b.outlet_id = ? AND b.status IN ('OPEN', 'PAID') AND b.closed_at IS NULL ORDER BY b.id DESC LIMIT 300`, outletId).toArray().map(summary(outletCharges(sql, outletId))) }
}

export function getBill(sql: SqlStorage, userId: number, outletId: number, billId: number): { bill: Bill } | RestoError {
  const scope = authorize(sql, userId, { outletId }, 'cashier')
  if ('error' in scope) return scope
  const bill = loadBill(sql, outletId, billId)
  return bill ? { bill } : notFound
}

type BillRow = { id: number; number: string; status: BillStatus; service_type: BillSummary['serviceType']; service_mode: string; table_id: number | null; closed_at: string | null }
/** The bill's own columns (not its items) within this outlet. */
export const billRow = (sql: SqlStorage, outletId: number, billId: number) =>
  sql.exec<BillRow>('SELECT id, number, status, service_type, service_mode, table_id, closed_at FROM resto_bills WHERE id = ? AND outlet_id = ?', billId, outletId).toArray()[0]

export const outletIsActive = (sql: SqlStorage, outletId: number): boolean =>
  sql.exec<{ active: number }>('SELECT active FROM resto_outlets WHERE id = ?', outletId).one().active === 1

type NewBillRow = { outletId: number; companyId: number; userId: number; serviceType: string; serviceMode: string; tableId: number | null; customerName: string; notes: string; now: Date }
/** Takes the next number of the outlet's local day (OUTLET-YYYYMMDD-NNNN) and inserts an OPEN bill. Call inside a transaction, after the checks. */
export function insertBill(sql: SqlStorage, bill: NewBillRow): { id: number; number: string } {
  const outlet = sql.exec<{ code: string; timezone: string }>('SELECT code, timezone FROM resto_outlets WHERE id = ?', bill.outletId).one()
  const date = localDate(bill.now, outlet.timezone)
  const seq = sql.exec<{ last_seq: number }>(`INSERT INTO resto_bill_counters (outlet_id, business_date, last_seq) VALUES (?, ?, 1)
    ON CONFLICT(outlet_id, business_date) DO UPDATE SET last_seq = last_seq + 1 RETURNING last_seq`, bill.outletId, date).one().last_seq
  const number = `${outlet.code}-${date.replaceAll('-', '')}-${String(seq).padStart(4, '0')}`
  const id = sql.exec<{ id: number }>(`INSERT INTO resto_bills (outlet_id, company_id, number, business_date, seq, service_type, service_mode, table_id, customer_name, notes, created_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`, bill.outletId, bill.companyId, number, date, seq, bill.serviceType, bill.serviceMode, bill.tableId, bill.customerName, bill.notes, bill.userId, bill.now.toISOString()).one().id
  return { id, number }
}

/**
 * Creates a bill with the next number of the outlet's local day (OUTLET-YYYYMMDD-NNNN). `key` makes the request
 * idempotent: a retry returns the same bill (`replayed`), a different request with the same key is a 409.
 * `now` exists so tests can cross the outlet-local midnight.
 */
export function createBill(storage: Storage, userId: number, outletId: number, value: unknown, now = new Date()): { bill: Bill; replayed?: true } | RestoError {
  const input = parseNewBill(value)
  if (!input) return { error: 'Data pesanan tidak valid: isi kunci operasi, jenis dan mode layanan, dan meja hanya untuk makan di tempat.', status: 400 }
  return storage.transactionSync(() => {
    const sql = storage.sql
    const scope = authorize(sql, userId, { outletId }, 'cashier')
    if ('error' in scope) return scope
    const payload = JSON.stringify({ serviceType: input.serviceType, serviceMode: input.serviceMode, tableId: input.tableId, customerName: input.customerName, notes: input.notes })
    const earlier = sql.exec<{ payload: string; result: string }>("SELECT payload, result FROM resto_operations WHERE outlet_id = ? AND key = ? AND kind = 'bill.create'", outletId, input.key).toArray()[0]
    if (earlier) {
      if (earlier.payload !== payload) return conflict('Kunci operasi ini sudah dipakai untuk permintaan yang berbeda.')
      return { bill: loadBill(sql, outletId, (JSON.parse(earlier.result) as { billId: number }).billId)!, replayed: true }
    }
    if (sql.exec('SELECT 1 FROM resto_operations WHERE outlet_id = ? AND key = ?', outletId, input.key).toArray().length) return conflict('Kunci operasi ini sudah dipakai untuk permintaan yang berbeda.')
    if (!outletIsActive(sql, outletId)) return conflict('Outlet nonaktif tidak dapat membuat pesanan baru.')
    const table = tableCheck(sql, outletId, input.tableId)
    if (table && 'error' in table) return table
    const { id, number } = insertBill(sql, { outletId, companyId: scope.companyId, userId, ...input, now })
    sql.exec("INSERT INTO resto_operations (outlet_id, key, kind, payload, result) VALUES (?, ?, 'bill.create', ?, ?)", outletId, input.key, payload, JSON.stringify({ billId: id }))
    writeAudit(sql, { companyId: scope.companyId, outletId, actorUserId: userId, entity: 'bill', entityId: String(id), action: 'bill.create', detail: number })
    return { bill: loadBill(sql, outletId, id)! }
  })
}

/** A table must exist in this outlet (404 otherwise) and be active (409). Null means "no table". */
function tableCheck(sql: SqlStorage, outletId: number, tableId: number | null): { label: string } | RestoError | null {
  if (tableId === null) return null
  const table = sql.exec<{ label: string; active: number }>('SELECT label, active FROM resto_tables WHERE id = ? AND outlet_id = ?', tableId, outletId).toArray()[0]
  if (!table) return notFound
  return table.active ? { label: table.label } : conflict('Meja ini diarsipkan dan tidak bisa dipakai.')
}

/** Customer name, notes, and the table of an OPEN bill. Assigning or moving a table changes only the reference. */
export function updateBill(storage: Storage, userId: number, outletId: number, billId: number, value: unknown): { bill: Bill } | RestoError {
  const input = parseBillEdit(value)
  if (!input) return { error: 'Perubahan pesanan tidak valid.', status: 400 }
  return storage.transactionSync(() => {
    const sql = storage.sql
    const scope = authorize(sql, userId, { outletId }, 'cashier')
    if ('error' in scope) return scope
    const bill = billRow(sql, outletId, billId)
    if (!bill) return notFound
    if (bill.status !== 'OPEN') return conflict('Pesanan ini sudah tidak terbuka sehingga tidak bisa diubah.', { status: bill.status })
    let tableId = bill.table_id, newLabel: string | null | undefined
    const serviceType = input.serviceType ?? bill.service_type
    if (serviceType !== bill.service_type) {
      // The kitchen reads the service type from the lines it already has: it is fixed once a line is submitted.
      if (sql.exec("SELECT 1 FROM resto_bill_items WHERE bill_id = ? AND status NOT IN ('ADDED', 'CANCELED') LIMIT 1", billId).toArray().length) return conflict('Jenis layanan tidak bisa diubah setelah pesanan dikirim.', { status: bill.status })
      if (serviceType === 'TAKEAWAY' && input.tableId === undefined) { tableId = null; newLabel = null }
    }
    if (input.tableId !== undefined) {
      if (input.tableId !== null && serviceType !== 'DINE_IN') return conflict('Pesanan bawa pulang tidak memakai meja.')
      const table = tableCheck(sql, outletId, input.tableId)
      if (table && 'error' in table) return table
      tableId = input.tableId
      newLabel = table?.label ?? null
    }
    const oldLabel = bill.table_id === null ? null : sql.exec<{ label: string }>('SELECT label FROM resto_tables WHERE id = ?', bill.table_id).one().label
    sql.exec('UPDATE resto_bills SET table_id = ?, service_type = ?, customer_name = coalesce(?, customer_name), notes = coalesce(?, notes) WHERE id = ?', tableId, serviceType, input.customerName ?? null, input.notes ?? null, billId)
    if (serviceType !== bill.service_type) writeAudit(sql, { companyId: scope.companyId, outletId, actorUserId: userId, entity: 'bill', entityId: String(billId), action: 'bill.service_type', detail: `${bill.number}: ${serviceType}` })
    if (tableId !== bill.table_id) writeAudit(sql, { companyId: scope.companyId, outletId, actorUserId: userId, entity: 'bill', entityId: String(billId), action: 'bill.table', detail: `${bill.number}: ${oldLabel ?? '—'} → ${newLabel ?? '—'}` })
    return { bill: loadBill(sql, outletId, billId)! }
  })
}

/**
 * Cancels an OPEN bill. Items still ADDED are canceled with it; any item that already entered production or was
 * delivered blocks the cancellation until it is resolved through its own rules. A reason is required when the bill has lines.
 */
export function cancelBill(storage: Storage, userId: number, outletId: number, billId: number, value: unknown, now = new Date()): { bill: Bill } | RestoError {
  const input = parseReason(value, false)
  if (!input) return { error: 'Alasan pembatalan tidak valid (maksimal 300 karakter).', status: 400 }
  return storage.transactionSync(() => {
    const sql = storage.sql
    const scope = authorize(sql, userId, { outletId }, 'cashier')
    if ('error' in scope) return scope
    const bill = billRow(sql, outletId, billId)
    if (!bill) return notFound
    if (bill.status !== 'OPEN') return conflict('Pesanan ini sudah tidak terbuka sehingga tidak bisa dibatalkan.', { status: bill.status })
    const statuses = sql.exec<{ status: ItemStatus }>('SELECT status FROM resto_bill_items WHERE bill_id = ?', billId).toArray().map(r => r.status)
    if (statuses.some(s => s !== 'ADDED' && s !== 'CANCELED' && s !== 'VOID')) return conflict('Masih ada item yang diproses atau sudah diantar. Selesaikan atau batalkan item itu dulu.')
    if (statuses.includes('ADDED') && !input.reason) return { error: 'Alasan pembatalan wajib diisi karena pesanan sudah punya item.', status: 400 }
    const at = now.toISOString()
    sql.exec("UPDATE resto_bill_items SET status = 'CANCELED', status_reason = 'Bill dibatalkan', status_changed_by = ?, status_changed_at = ? WHERE bill_id = ? AND status = 'ADDED'", userId, at, billId)
    sql.exec("UPDATE resto_bills SET status = 'CANCELED', canceled_by = ?, canceled_at = ?, cancel_reason = ? WHERE id = ?", userId, at, input.reason, billId)
    writeAudit(sql, { companyId: scope.companyId, outletId, actorUserId: userId, entity: 'bill', entityId: String(billId), action: 'bill.cancel', reason: input.reason ?? undefined, detail: bill.number })
    return { bill: loadBill(sql, outletId, billId)! }
  })
}

