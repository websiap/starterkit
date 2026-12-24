import { MAX_MONEY, parseSettle, type Access, type Bill, type DiscountKind, type Receipt, type RestoError, type SettleInput } from './contract'
import { writeAudit } from './audit'
import { billRow, billSubtotal, conflict, loadBill, loadRefund } from './bills'
import { computeCharges, overLimit } from './charges'
import { closeIfDone } from './closure'
import { outletCharges, outletFlow } from './outlet'
import { openShiftOf } from './shifts'
import { authorize, notFound } from './scope'
import { localDate } from './time'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

// Full settlement of one bill. The server computes the total from the lines that count; the client sends only the
// allocations. Settlement, allocations, PAID status, receipt snapshot, operation record, and audit are written in one
// transaction: a failure anywhere leaves nothing behind. Allocations, settlements, and receipts are append-only.
// The settling account must have an open shift at the outlet; the settlement records it (SPEC "Cashier shifts").

/** Settles an OPEN bill. A retry with the same key and request returns the original (`replayed`); another request with that key is a 409. */
export function settleBill(storage: Storage, userId: number, outletId: number, billId: number, value: unknown, now = new Date()): { bill: Bill; replayed?: true } | RestoError {
  const input = parseSettle(value)
  if (!input) return BAD_SETTLE
  return storage.transactionSync(() => {
    const scope = authorize(storage.sql, userId, { outletId }, 'cashier')
    if ('error' in scope) return scope
    return settleInside(storage.sql, scope, userId, outletId, billId, input, now)
  })
}

export const BAD_SETTLE: RestoError = { error: 'Data pembayaran tidak valid: isi kunci operasi dan alokasi (metode dan jumlah bulat positif); uang tunai diterima harus mencukupi bagian tunai.', status: 400 }

/** The settlement itself, for callers inside a transaction with an authorized `scope`. Every check comes before the first write. */
export function settleInside(sql: SqlStorage, scope: Access, userId: number, outletId: number, billId: number, input: SettleInput, now: Date): { bill: Bill; replayed?: true } | RestoError {
  const bill = billRow(sql, outletId, billId)
  if (!bill) return notFound
  const payload = JSON.stringify({ billId, payments: input.payments, cashTendered: input.cashTendered })
  const earlier = sql.exec<{ kind: string; payload: string; result: string }>('SELECT kind, payload, result FROM resto_operations WHERE outlet_id = ? AND key = ?', outletId, input.key).toArray()[0]
  if (earlier) {
    if (earlier.kind !== 'bill.settle' || earlier.payload !== payload) return conflict('Kunci operasi ini sudah dipakai untuk permintaan yang berbeda.')
    return { bill: loadBill(sql, outletId, billId)!, replayed: true }
  }
  const rates = outletCharges(sql, outletId)
  const off = sql.exec<{ kind: DiscountKind | null; value: number; reason: string; limit_pct: number | null }>('SELECT discount_kind AS kind, discount_value AS value, discount_reason AS reason, discount_limit AS limit_pct FROM resto_bills WHERE id = ?', billId).one()
  const discount = off.kind ? { kind: off.kind, value: off.value } : null
  const charges = computeCharges(billSubtotal(sql, billId), bill.service_type, rates, discount)
  const { total } = charges
  if (bill.status !== 'OPEN') return conflict('Pesanan ini sudah tidak terbuka sehingga tidak bisa dibayar.', { status: bill.status, total })
  const counted = sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM resto_bill_items WHERE bill_id = ? AND status NOT IN ('CANCELED', 'VOID')", billId).one().n
  if (!counted) return conflict('Pesanan kosong tidak bisa dibayar.', { status: bill.status, total })
  // A cashier's rupiah discount is a bigger share once lines are removed.
  if (discount && off.limit_pct !== null && overLimit(charges.subtotal, discount, off.limit_pct)) return conflict(`Diskon melebihi batas kasir (${off.limit_pct}%). Ubah diskon atau minta supervisor.`, { status: bill.status, total })
  if (total > MAX_MONEY) return conflict('Total pesanan melampaui batas yang didukung.', { status: bill.status, total })
  const allocated = input.payments.reduce((sum, p) => sum + p.amount, 0)
  if (allocated !== total) return conflict(total === 0 ? 'Total pesanan nol: tidak perlu alokasi pembayaran.' : `Jumlah alokasi (${allocated}) harus sama dengan total pesanan (${total}).`, { status: bill.status, total })
  const cash = input.payments.filter(p => p.method === 'CASH').reduce((sum, p) => sum + p.amount, 0)
  const tendered = cash ? input.cashTendered ?? cash : null
  const change = tendered === null ? null : tendered - cash
  // The settling account's open shift at this outlet, checked in this transaction: a shift closed meanwhile is simply not found.
  const shift = openShiftOf(sql, outletId, userId)
  if (!shift) return conflict('Buka shift kasir dulu sebelum menerima pembayaran.', { status: bill.status, total, shift: null })
  const at = now.toISOString()
  const outlet = sql.exec<{ code: string; name: string; address: string; timezone: string; receipt_header: string; receipt_footer: string }>('SELECT code, name, address, timezone, receipt_header, receipt_footer FROM resto_outlets WHERE id = ?', outletId).one()
  const date = localDate(now, outlet.timezone)
  if (!sql.exec("UPDATE resto_bills SET status = 'PAID' WHERE id = ? AND status = 'OPEN' RETURNING id", billId).toArray().length) return conflict('Bill ini sudah tidak terbuka.')
  const settlementId = sql.exec<{ id: number }>(`INSERT INTO resto_settlements (bill_id, outlet_id, company_id, business_date, total, cash_tendered, cash_change, settled_by, settled_at, shift_id, subtotal, discount, service, tax, rounding)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`, billId, outletId, scope.companyId, date, total, tendered, change, userId, at, shift.id,
  charges.subtotal, charges.discount, charges.service, charges.tax, charges.rounding).one().id
  for (const p of input.payments) sql.exec('INSERT INTO resto_payments (settlement_id, bill_id, outlet_id, company_id, method, amount, reference, actor_user_id, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', settlementId, billId, outletId, scope.companyId, p.method, p.amount, p.reference, userId, at)

  const head = sql.exec<{ number: string; service_type: Receipt['serviceType']; service_mode: Receipt['serviceMode']; label: string | null; customer_name: string; created_at: string; cashier: string }>(
    `SELECT b.number, b.service_type, b.service_mode, t.label, b.customer_name, b.created_at, (SELECT username FROM users WHERE id = ?) AS cashier
      FROM resto_bills b LEFT JOIN resto_tables t ON t.id = b.table_id WHERE b.id = ?`, userId, billId).one()
  const mods = sql.exec<{ item_id: number; name: string; price: number }>('SELECT m.item_id, m.name, m.price FROM resto_bill_item_modifiers m JOIN resto_bill_items i ON i.id = m.item_id WHERE i.bill_id = ? ORDER BY m.item_id, m.modifier_id', billId).toArray()
  const lines = sql.exec<{ id: number; product_name: string; qty: number; unit_price: number; note: string }>(
    "SELECT id, product_name, qty, unit_price, note FROM resto_bill_items WHERE bill_id = ? AND status NOT IN ('CANCELED', 'VOID') ORDER BY id", billId).toArray().map(i => {
    const modifiers = mods.filter(m => m.item_id === i.id).map(m => ({ name: m.name, price: m.price }))
    return { name: i.product_name, qty: i.qty, unitPrice: i.unit_price, modifiers, note: i.note, lineTotal: (i.unit_price + modifiers.reduce((sum, m) => sum + m.price, 0)) * i.qty }
  })
  const receipt: Receipt = {
    billNumber: head.number, serviceType: head.service_type, serviceMode: head.service_mode, tableLabel: head.label, customerName: head.customer_name,
    createdAt: head.created_at, settledAt: at, businessDate: date, cashierName: head.cashier,
    outlet: { code: outlet.code, name: outlet.name, address: outlet.address, receiptHeader: outlet.receipt_header, receiptFooter: outlet.receipt_footer, timezone: outlet.timezone },
    lines, total, payments: input.payments, cashTendered: tendered, cashChange: change,
    charges, rates: { serviceBps: rates.serviceBps, taxBps: rates.taxBps, rounding: rates.rounding },
  }
  sql.exec('INSERT INTO resto_receipts (bill_id, settlement_id, outlet_id, snapshot, created_at) VALUES (?, ?, ?, ?, ?)', billId, settlementId, outletId, JSON.stringify(receipt), at)
  sql.exec("INSERT INTO resto_operations (outlet_id, key, kind, payload, result) VALUES (?, ?, 'bill.settle', ?, ?)", outletId, input.key, payload, JSON.stringify({ billId }))
  writeAudit(sql, { companyId: scope.companyId, outletId, actorUserId: userId, entity: 'bill', entityId: String(billId), action: 'bill.settle', detail: `${bill.number}: ${total}` })
  if (outletFlow(sql, outletId).autoClose) closeIfDone(sql, scope.companyId, outletId, userId, billId, now)
  return { bill: loadBill(sql, outletId, billId)! }
}

/** The stored receipt of a settled bill. Printing and reprinting read only this snapshot. */
export function getReceipt(sql: SqlStorage, userId: number, outletId: number, billId: number): { receipt: Receipt } | RestoError {
  const scope = authorize(sql, userId, { outletId }, 'cashier')
  if ('error' in scope) return scope
  const row = sql.exec<{ snapshot: string }>('SELECT snapshot FROM resto_receipts WHERE bill_id = ? AND outlet_id = ?', billId, outletId).toArray()[0]
  if (!row) return notFound
  const refunded = loadRefund(sql, billId)
  return { receipt: { ...(JSON.parse(row.snapshot) as Receipt), ...(refunded ? { refundedAt: refunded.at } : {}) } }
}
