// Orders for staff (Durable Object only): the list with Berdu's tabs, the detail page, and staff notes. Payment and
// shipping actions join here step by step (PLAN.md, Phase 5).
import type { ListPage } from '@/features/list/contract'
import { getSetting } from '@/features/settings/server'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { rupiah } from './format'
import { moveOrderStock, takeUniqueCode } from './orders'
import { applyUniqueCode, type UniqueCodeMode } from './payment'
import { STAFF_NOTE_MAX, type AdminOrder, type AdminOrderItem, type OrderEvent, type OrderSummary, type PaymentAction, type PaymentReportView, type PaymentStatus, type PrintKind, type ShipmentView, type ShippingAction } from './order'
import { general } from './general'
import { listBankAccounts } from './payments'

const FAILED = `('failed', 'rejected', 'cancelled', 'expired')`
const DONE = `(shipping_status = 'delivered' OR (payment_status = 'paid' AND shipping_status = 'none'))`

/**
 * Berdu's list tabs. Belum Dikirim is what can be shipped now: paid or Bayar di Tempat, not yet sent. Aktif is every
 * order still in play: not failed or refunded, and not finished.
 */
const TABS: Record<string, string> = {
  active: `payment_status NOT IN ${FAILED} AND payment_status <> 'refunded' AND NOT ${DONE}`,
  unshipped: `shipping_status = 'unshipped' AND payment_status IN ('paid', 'cod')`,
  packed: `shipping_status = 'packed'`,
  shipped: `shipping_status IN ('partial', 'shipped', 'delivered')`,
  unpaid: `payment_status IN ('unpaid', 'confirmable', 'awaiting_shipping_cost')`,
  paid: `payment_status = 'paid'`,
  refunded: `payment_status = 'refunded'`,
  succeeded: `payment_status = 'paid' AND shipping_status IN ('shipped', 'delivered', 'none')`,
  failed: `payment_status IN ${FAILED}`,
  done: DONE,
}

const PAYMENT_VALUES = ['unpaid', 'confirmable', 'processing', 'cod', 'failed', 'paid', 'rejected', 'cancelled', 'expired', 'refund_requested', 'refunded', 'refund_rejected', 'awaiting_shipping_cost']
const SHIPPING_VALUES = ['unshipped', 'packed', 'partial', 'shipped', 'delivered', 'none', 'return_sent', 'return_received']
const valuesOf = (list: string[]) => Object.fromEntries(list.map((v) => [v, v]))

const ORDER_LIST: ListSpec = {
  search: 'haystack',
  sort: { created_at: 'id', total: 'total' },
  defaultSort: '-created_at',
  facets: {
    payment: { column: 'payment_status', values: valuesOf(PAYMENT_VALUES) },
    shipping: { column: 'shipping_status', values: valuesOf(SHIPPING_VALUES) },
    method: { column: 'payment_method', values: { transfer: 'transfer', cod: 'cod' } },
  },
}

// The phone is searchable as written and as bare digits; resi numbers too.
const ORDER_ROWS = `(SELECT o.id, o.number, o.name, o.email, o.phone, o.total, o.payment_status, o.shipping_status, o.payment_method, o.shipping_cost, o.created_at,
  (SELECT coalesce(sum(qty), 0) FROM shopkit_order_items i WHERE i.order_id = o.id) AS item_count,
  o.number || ' ' || o.name || ' ' || o.email || ' ' || o.phone || ' ' || replace(replace(replace(o.phone, ' ', ''), '-', ''), '+', '')
    || ' ' || coalesce((SELECT group_concat(resi, ' ') FROM shopkit_shipments s WHERE s.order_id = o.id), '') AS haystack
  FROM shopkit_orders o)`

/** Midnight at the start of `date` (YYYY-MM-DD) in the store's time zone. Indonesian zones keep one offset all year. */
export function dayStart(date: string, timeZone: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null
  const utc = Date.parse(`${date}T00:00:00Z`)
  if (!Number.isFinite(utc)) return null
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(new Date(utc))
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value)
  const offset = Date.UTC(part('year'), part('month') - 1, part('day'), part('hour'), part('minute')) - utc
  return utc - offset
}

/** Daftar Order: `?tab=` (ORDER_TABS), `q`, facets, and `from`/`to` days (inclusive) in the store's time zone. */
export function listOrders(sql: SqlStorage, search: string): ListPage<OrderSummary> {
  const params = new URLSearchParams(search)
  const where: string[] = []
  const values: SqlStorageValue[] = []
  const tab = TABS[params.get('tab') ?? '']
  if (tab) where.push(tab)
  const zone = getSetting(sql, 'shopkit.timezone')
  const from = dayStart(params.get('from') ?? '', zone)
  if (from !== null) { where.push('created_at >= ?'); values.push(from) }
  const to = dayStart(params.get('to') ?? '', zone)
  if (to !== null) { where.push('created_at < ?'); values.push(to + 86_400_000) }
  const base = where.length ? { where: where.map((w) => `(${w})`).join(' AND '), params: values } : undefined
  const page = listPage<OrderSummary & { haystack?: string }>(sql, ORDER_ROWS, '*', ORDER_LIST, parseListQuery(params, ORDER_LIST), base)
  return { total: page.total, items: page.items.map(({ haystack: _, ...row }) => row) }
}

type Row = {
  id: number; number: string; secret: string; email: string; name: string; phone: string; dropship_name: string | null; dropship_phone: string | null
  region_label: string; address: string; postal_code: string; note: string; newsletter: number; pickup: number; shipping_name: string; shipping_estimate: string
  shipping_cost: number | null; grams: number; payment_method: AdminOrder['paymentMethod']; unique_code: number; subtotal: number; discount: number; total: number | null
  payment_status: AdminOrder['paymentStatus']; shipping_status: AdminOrder['shippingStatus']; stock_status: AdminOrder['stockStatus']; staff_note: string
  refund_reason: string | null; expires_at: number | null; paid_at: number | null; created_at: number
  printed_invoice: number | null; printed_slip: number | null; printed_thermal: number | null
}

/** The detail page's order. Null for an unknown number. */
export function getAdminOrder(sql: SqlStorage, number: string): AdminOrder | null {
  const row = sql.exec<Row>('SELECT * FROM shopkit_orders WHERE number = ?', number).toArray()[0]
  if (!row) return null
  const shipments = listShipments(sql, row.id)
  const shippedQty = shippedByPosition(shipments)
  const items = sql.exec<{ position: number; product_code: string | null; name: string; variant: string; sku: string; image: string | null; qty: number; price: number; compare_at: number | null; cost: number | null; grams: number }>(
    `SELECT i.position, p.code AS product_code, i.name, i.variant, i.sku, i.image, i.qty, i.price, i.compare_at, i.cost, i.grams
     FROM shopkit_order_items i LEFT JOIN shopkit_products p ON p.id = i.product_id WHERE i.order_id = ? ORDER BY i.position`, row.id).toArray()
    .map((i): AdminOrderItem => ({ position: i.position, shipped: shippedQty.get(i.position) ?? 0, productCode: i.product_code, name: i.name, variant: i.variant, sku: i.sku, image: i.image, qty: i.qty, price: i.price, compareAt: i.compare_at, cost: i.cost, grams: i.grams, subtotal: i.price * i.qty }))
  const costed = items.filter((i) => i.cost !== null)
  const payments = sql.exec<PaymentReportView & { at: number }>(`SELECT transfer_date AS transferDate, to_bank AS toBank, to_name AS toName, to_number AS toNumber,
    from_bank AS fromBank, from_name AS fromName, amount, proof, status, created_at AS at FROM shopkit_order_payments WHERE order_id = ? ORDER BY created_at DESC, id DESC`, row.id).toArray()
  const events = sql.exec<OrderEvent>(`SELECT e.type, e.detail, u.username AS actor, e.at FROM shopkit_order_events e LEFT JOIN users u ON u.id = e.actor_id
    WHERE e.order_id = ? ORDER BY e.at, e.id`, row.id).toArray()
  return {
    number: row.number, invoiceUrl: `/invoice/${encodeURIComponent(row.number)}?s=${row.secret}`, createdAt: row.created_at, expiresAt: row.expires_at, paidAt: row.paid_at,
    paymentStatus: row.payment_status, shippingStatus: row.shipping_status, stockStatus: row.stock_status, paymentMethod: row.payment_method,
    buyer: { name: row.name, email: row.email, phone: row.phone, newsletter: !!row.newsletter },
    dropshipper: row.dropship_name ? { name: row.dropship_name, phone: row.dropship_phone ?? '' } : null,
    address: row.pickup ? null : { line: row.address, region: row.region_label, postalCode: row.postal_code },
    shipping: { name: row.shipping_name, estimate: row.shipping_estimate, cost: row.shipping_cost, grams: row.grams, pickup: !!row.pickup },
    note: row.note, staffNote: row.staff_note, refundReason: row.refund_reason,
    items, subtotal: row.subtotal, discount: row.discount, uniqueCode: row.unique_code, total: row.total,
    profit: { total: costed.reduce((sum, i) => sum + (i.price - i.cost!) * i.qty, 0) - (costed.length ? row.discount : 0), missingCost: items.length - costed.length },
    payments, shipments, events,
    printed: { invoice: row.printed_invoice !== null, slip: row.printed_slip !== null, thermal: row.printed_thermal !== null },
  }
}

export function listShipments(sql: SqlStorage, orderId: number): ShipmentView[] {
  const rows = sql.exec<{ id: number; courier: string; resi: string; actor: string | null; at: number }>(`SELECT s.id, s.courier, s.resi, u.username AS actor, s.created_at AS at
    FROM shopkit_shipments s LEFT JOIN users u ON u.id = s.actor_id WHERE s.order_id = ? ORDER BY s.created_at, s.id`, orderId).toArray()
  const items = sql.exec<{ shipment_id: number; position: number; qty: number }>(`SELECT shipment_id, position, qty FROM shopkit_shipment_items
    WHERE shipment_id IN (SELECT id FROM shopkit_shipments WHERE order_id = ?) ORDER BY position`, orderId).toArray()
  return rows.map((r) => ({ ...r, items: items.filter((i) => i.shipment_id === r.id).map(({ position, qty }) => ({ position, qty })) }))
}

const shippedByPosition = (shipments: ShipmentView[]) => {
  const map = new Map<number, number>()
  for (const s of shipments) for (const i of s.items) map.set(i.position, (map.get(i.position) ?? 0) + i.qty)
  return map
}

/** Catatan staf: replaces the note and records who wrote it. Null for an unknown number. */
export function saveStaffNote(sql: SqlStorage, actorId: number, number: string, note: string): { ok: true } | { errors: { note: string } } | null {
  const text = note.trim()
  if (text.length > STAFF_NOTE_MAX) return { errors: { note: `Catatan paling banyak ${STAFF_NOTE_MAX} karakter.` } }
  const row = sql.exec<{ id: number }>('SELECT id FROM shopkit_orders WHERE number = ?', number).toArray()[0]
  if (!row) return null
  const now = Date.now()
  sql.exec('UPDATE shopkit_orders SET staff_note = ?, updated_at = ? WHERE id = ?', text, now, row.id)
  sql.exec('INSERT INTO shopkit_order_events (order_id, type, detail, actor_id, at) VALUES (?, ?, ?, ?, ?)', row.id, 'note', text, actorId, now)
  return { ok: true }
}

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

const takeStock = (sql: SqlStorage, row: Pick<Row, 'id' | 'number'>, reason: string, actorId: number) => {
  sql.exec(`UPDATE shopkit_orders SET stock_status = 'reduced' WHERE id = ?`, row.id)
  moveOrderStock(sql, row.id, row.number, -1, reason, actorId)
}

export type StaffActionResult = { ok: true } | { status: 409; error: string } | { errors: Record<string, string> } | null

const WAITING: PaymentStatus[] = ['unpaid', 'confirmable', 'awaiting_shipping_cost']
const NOT_SENT = ['unshipped', 'packed']

/**
 * Berdu's payment actions on one order, in one transaction. Stock: an order that becomes paid takes its stock if it
 * has not yet (unless the store takes stock at shipment); refusing or expiring it gives taken stock back; rejecting a buyer's report gives back what the report
 * took ("Kurangi stok ketika" is Konfirmasi Pembayaran oleh Pembeli). Null for an unknown number.
 */
export function paymentAction(storage: Storage, actorId: number, number: string, input: PaymentAction): StaffActionResult {
  const { sql } = storage
  return storage.transactionSync((): StaffActionResult => {
    const row = sql.exec<Row>('SELECT * FROM shopkit_orders WHERE number = ?', number).toArray()[0]
    if (!row) return null
    const now = Date.now()
    const conflict = (error: string) => ({ status: 409 as const, error })
    const log = (type: string, detail = '') => sql.exec('INSERT INTO shopkit_order_events (order_id, type, detail, actor_id, at) VALUES (?, ?, ?, ?, ?)', row.id, type, detail, actorId, now)
    const setReports = (status: 'accepted' | 'rejected') => sql.exec(`UPDATE shopkit_order_payments SET status = ? WHERE order_id = ? AND status = 'pending'`, status, row.id)
    const giveBack = () => {
      if (row.stock_status !== 'reduced') return
      sql.exec(`UPDATE shopkit_orders SET stock_status = 'not_reduced' WHERE id = ?`, row.id)
      moveOrderStock(sql, row.id, row.number, 1, 'restore', actorId)
    }
    const setStatus = (status: PaymentStatus, extra = '', ...values: SqlStorageValue[]) =>
      sql.exec(`UPDATE shopkit_orders SET payment_status = ?, updated_at = ?${extra} WHERE id = ?`, status, now, ...values, row.id)
    const base = (cost: number | null) => row.subtotal - row.discount + (cost ?? 0)

    switch (input.action) {
      case 'paid': {
        if (row.payment_status === 'awaiting_shipping_cost') return conflict('Isi ongkos kirim dulu.')
        if (!['unpaid', 'confirmable', 'cod', 'expired'].includes(row.payment_status)) return conflict('Order ini tidak bisa ditandai terbayar.')
        setStatus('paid', ', paid_at = ?', now)
        setReports('accepted')
        if (row.stock_status === 'not_reduced' && getSetting(sql, 'shopkit.reduceStockOn') !== 'shipment') takeStock(sql, row, 'paid', actorId)
        log('paid', row.payment_status === 'confirmable' ? 'Konfirmasi pembayaran pembeli diterima' : 'Ditandai terbayar')
        return { ok: true }
      }
      case 'reject_report': {
        if (row.payment_status !== 'confirmable') return conflict('Tidak ada konfirmasi pembayaran yang menunggu.')
        setStatus('unpaid')
        setReports('rejected')
        if (getSetting(sql, 'shopkit.reduceStockOn') === 'buyer_confirm') giveBack()
        log('report_rejected')
        return { ok: true }
      }
      case 'reject': {
        const open = WAITING.includes(row.payment_status) || row.payment_status === 'cod'
        if (!open || !NOT_SENT.includes(row.shipping_status)) return conflict('Order ini tidak bisa ditolak lagi.')
        setStatus('rejected')
        setReports('rejected')
        giveBack()
        log('rejected', input.reason)
        return { ok: true }
      }
      case 'expire': {
        if (!WAITING.includes(row.payment_status)) return conflict('Hanya order yang belum dibayar yang bisa ditandai expired.')
        setStatus('expired')
        setReports('rejected')
        giveBack()
        log('expired')
        return { ok: true }
      }
      case 'method': {
        if (!['unpaid', 'cod'].includes(row.payment_status) || !NOT_SENT.includes(row.shipping_status) || row.shipping_cost === null) return conflict('Metode pembayaran order ini tidak bisa diubah.')
        if (row.payment_method === input.method) return conflict('Order ini sudah memakai metode itu.')
        if (input.method === 'cod') {
          sql.exec(`UPDATE shopkit_orders SET payment_method = 'cod', payment_status = 'cod', unique_code = 0, total = ?, expires_at = NULL, updated_at = ? WHERE id = ?`, base(row.shipping_cost), now, row.id)
          log('method', 'Transfer Bank → Bayar di Tempat')
        } else {
          const applied = applyUniqueCode(base(row.shipping_cost), takeUniqueCode(sql), getSetting(sql, 'shopkit.uniqueCode') as UniqueCodeMode)
          const expireAfter = getSetting(sql, 'shopkit.expireAfter')
          sql.exec(`UPDATE shopkit_orders SET payment_method = 'transfer', payment_status = 'unpaid', unique_code = ?, total = ?, expires_at = ?, updated_at = ? WHERE id = ?`,
            applied.uniqueCode, applied.total, expireAfter === 'never' ? null : now + Number(expireAfter) * 60_000, now, row.id)
          log('method', 'Bayar di Tempat → Transfer Bank')
        }
        return { ok: true }
      }
      case 'total': {
        if (!['unpaid', 'confirmable', 'cod'].includes(row.payment_status) || row.total === null) return conflict('Total order ini tidak bisa diubah.')
        sql.exec('UPDATE shopkit_orders SET total = ?, updated_at = ? WHERE id = ?', input.total, now, row.id)
        log('total', `${rupiah(row.total)} → ${rupiah(input.total)}`)
        return { ok: true }
      }
      case 'shipping_cost': {
        if (row.shipping_cost !== null || !['awaiting_shipping_cost', 'cod'].includes(row.payment_status)) return conflict('Ongkos kirim order ini sudah diisi.')
        const transfer = row.payment_method === 'transfer'
        const applied = transfer ? applyUniqueCode(base(input.cost), takeUniqueCode(sql), getSetting(sql, 'shopkit.uniqueCode') as UniqueCodeMode) : { uniqueCode: 0, total: base(input.cost) }
        sql.exec('UPDATE shopkit_orders SET shipping_cost = ?, unique_code = ?, total = ?, payment_status = ?, updated_at = ? WHERE id = ?',
          input.cost, applied.uniqueCode, applied.total, transfer ? 'unpaid' : 'cod', now, row.id)
        log('shipping_cost', rupiah(input.cost))
        return { ok: true }
      }
    }
  })
}

/**
 * Berdu's shipping actions, for paid and Bayar di Tempat orders. Kirim Barang sends all that is left or some items;
 * the order becomes Terkirim Sebagian until every item has gone. Stock is taken at the first shipment when the store
 * takes it then (or when nothing took it yet). Null for an unknown number or shipment.
 */
export function shippingAction(storage: Storage, actorId: number, number: string, input: ShippingAction): StaffActionResult {
  const { sql } = storage
  return storage.transactionSync((): StaffActionResult => {
    const row = sql.exec<Row>('SELECT * FROM shopkit_orders WHERE number = ?', number).toArray()[0]
    if (!row) return null
    const now = Date.now()
    const conflict = (error: string) => ({ status: 409 as const, error })
    const log = (type: string, detail = '') => sql.exec('INSERT INTO shopkit_order_events (order_id, type, detail, actor_id, at) VALUES (?, ?, ?, ?, ?)', row.id, type, detail, actorId, now)
    const setStatus = (status: string) => sql.exec('UPDATE shopkit_orders SET shipping_status = ?, updated_at = ? WHERE id = ?', status, now, row.id)
    const payable = row.payment_status === 'paid' || row.payment_status === 'cod'

    switch (input.action) {
      case 'pack': {
        if (!payable || row.shipping_status !== 'unshipped') return conflict('Hanya order terbayar atau Bayar di Tempat yang belum dikirim yang bisa dipacking.')
        setStatus('packed')
        log('packed')
        return { ok: true }
      }
      case 'ship': {
        if (!payable || !['unshipped', 'packed', 'partial'].includes(row.shipping_status)) return conflict('Order ini belum bisa dikirim atau sudah terkirim semua.')
        const items = sql.exec<{ position: number; qty: number; name: string }>('SELECT position, qty, name FROM shopkit_order_items WHERE order_id = ? ORDER BY position', row.id).toArray()
        const shipped = shippedByPosition(listShipments(sql, row.id))
        const left = new Map(items.map((i) => [i.position, i.qty - (shipped.get(i.position) ?? 0)]))
        const sending = input.items ?? [...left].filter(([, qty]) => qty > 0).map(([position, qty]) => ({ position, qty }))
        if (input.items) {
          const seen = new Set<number>()
          for (const item of input.items) {
            if (seen.has(item.position) || item.qty > (left.get(item.position) ?? 0)) return { errors: { items: 'Jumlah yang dikirim melebihi sisa barang.' } }
            seen.add(item.position)
          }
        }
        if (!sending.length) return conflict('Semua barang sudah dikirim.')
        const { id } = sql.exec<{ id: number }>('INSERT INTO shopkit_shipments (order_id, courier, resi, actor_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING id',
          row.id, input.courier, input.resi, actorId, now, now).one()
        for (const item of sending) {
          sql.exec('INSERT INTO shopkit_shipment_items (shipment_id, position, qty) VALUES (?, ?, ?)', id, item.position, item.qty)
          left.set(item.position, left.get(item.position)! - item.qty)
        }
        setStatus([...left.values()].every((qty) => qty <= 0) ? 'shipped' : 'partial')
        if (row.stock_status === 'not_reduced') takeStock(sql, row, 'shipment', actorId)
        const names = new Map(items.map((i) => [i.position, i.name]))
        log('shipped', `${input.courier}${input.resi ? ` ${input.resi}` : ''}: ${sending.map((i) => `${i.qty} × ${names.get(i.position)}`).join(', ')}`)
        return { ok: true }
      }
      case 'resi': {
        const shipment = sql.exec<{ resi: string }>('SELECT resi FROM shopkit_shipments WHERE id = ? AND order_id = ?', input.shipmentId, row.id).toArray()[0]
        if (!shipment) return null
        sql.exec('UPDATE shopkit_shipments SET courier = ?, resi = ?, updated_at = ? WHERE id = ?', input.courier, input.resi, now, input.shipmentId)
        log('resi', `${shipment.resi || '-'} → ${input.courier} ${input.resi || '-'}`)
        return { ok: true }
      }
      case 'cancel_shipment': {
        if (!['partial', 'shipped'].includes(row.shipping_status)) return conflict('Tidak ada pengiriman yang bisa dibatalkan.')
        const resi = listShipments(sql, row.id).map((s) => `${s.courier} ${s.resi}`.trim()).join(', ')
        sql.exec('DELETE FROM shopkit_shipments WHERE order_id = ?', row.id)
        setStatus('unshipped')
        log('shipment_cancelled', resi)
        return { ok: true }
      }
      case 'delivered': {
        if (row.shipping_status !== 'shipped') return conflict('Hanya order yang sudah terkirim semua yang bisa ditandai sampai.')
        setStatus('delivered')
        log('delivered')
        return { ok: true }
      }
    }
  })
}

/** Kurangi Stok / Kembalikan Stok on an order. Null for an unknown number. */
export function stockAction(storage: Storage, actorId: number, number: string, action: 'reduce' | 'restore'): StaffActionResult {
  const { sql } = storage
  return storage.transactionSync((): StaffActionResult => {
    const row = sql.exec<Row>('SELECT * FROM shopkit_orders WHERE number = ?', number).toArray()[0]
    if (!row) return null
    const now = Date.now()
    if (action === 'reduce') {
      if (row.stock_status === 'reduced') return { status: 409, error: 'Stok order ini sudah dikurangi.' }
      if (['failed', 'rejected', 'cancelled', 'expired', 'refunded'].includes(row.payment_status)) return { status: 409, error: 'Order ini sudah gagal atau direfund; stoknya tidak dikurangi.' }
      takeStock(sql, row, 'order_reduce', actorId)
    } else {
      if (row.stock_status !== 'reduced') return { status: 409, error: 'Stok order ini belum dikurangi.' }
      sql.exec(`UPDATE shopkit_orders SET stock_status = 'not_reduced' WHERE id = ?`, row.id)
      moveOrderStock(sql, row.id, row.number, 1, 'restore', actorId)
    }
    sql.exec('UPDATE shopkit_orders SET updated_at = ? WHERE id = ?', now, row.id)
    sql.exec('INSERT INTO shopkit_order_events (order_id, type, detail, actor_id, at) VALUES (?, ?, ?, ?, ?)', row.id, action === 'reduce' ? 'stock_reduced' : 'stock_restored', '', actorId, now)
    return { ok: true }
  })
}

const PRINT_COLUMNS: Record<PrintKind, string> = { invoice: 'printed_invoice', slip: 'printed_slip', thermal: 'printed_thermal' }

/** Tandai Sudah/Belum Print for some orders. */
export function markPrinted(sql: SqlStorage, numbers: string[], kind: PrintKind, printed: boolean) {
  const column = PRINT_COLUMNS[kind]
  sql.exec(`UPDATE shopkit_orders SET ${column} = ? WHERE number IN (SELECT value FROM json_each(?))`, printed ? Date.now() : null, JSON.stringify(numbers))
  return { ok: true as const }
}

export type PrintData = {
  store: { name: string; address: string; region: string; postalCode: string; phone: string; timezone: string }
  accounts: { bank: string; name: string; number: string }[]
  orders: AdminOrder[]
}

/** What the print pages show: the store and the orders found, in the order asked. */
export function printData(sql: SqlStorage, numbers: string[]): PrintData {
  const g = general(sql)
  const region = g.storeDistrict ? sql.exec<{ label: string }>('SELECT label FROM shopkit_regions WHERE code = ?', g.storeDistrict).toArray()[0]?.label ?? '' : ''
  return {
    store: { name: g.storeName, address: g.storeAddress, region, postalCode: g.storePostalCode, phone: g.storePhone, timezone: g.timezone },
    accounts: listBankAccounts(sql).map(({ bank, name, number }) => ({ bank, name, number })),
    orders: [...new Set(numbers)].map((n) => getAdminOrder(sql, n)).filter((o): o is AdminOrder => o !== null),
  }
}
