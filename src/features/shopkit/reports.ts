// Laporan Penjualan and Home's figures, computed in the Durable Object from orders and their items.
import { getSetting } from '@/features/settings/server'
import { hasLabelSql } from './labels'
import { SHIPPABLE_PAYMENT_SQL } from './order'
import { ORDER_METHOD_SQL } from './payment'
import { addDays, BREAKDOWN_ROWS, dayIn, daysBetween, dayStart, FAILED_STATUSES, provinceOf, type HomeFigures, type ReportPoint, type ReportQuery, type ReportRow, type SalesReport } from './report'

const PAYMENT_WHERE: Record<ReportQuery['payment'], string> = {
  valid: `o.payment_status NOT IN (${FAILED_STATUSES.map((s) => `'${s}'`).join(', ')})`,
  paid: `o.payment_status IN ('paid', 'refund_requested', 'refund_rejected')`,
  unpaid: `o.payment_status IN ('unpaid', 'confirmable', 'awaiting_shipping_cost', 'processing')`,
  cod: `o.payment_status = 'cod'`,
  refunded: `o.payment_status = 'refunded'`,
  all: '1',
}
const SHIPPING_WHERE: Record<ReportQuery['shipping'], string> = {
  all: '1', unshipped: `o.shipping_status IN ('unshipped', 'packed')`, shipped: `o.shipping_status IN ('partial', 'shipped')`,
  delivered: `o.shipping_status = 'delivered'`, returned: `o.shipping_status IN ('return_sent', 'return_received')`,
}

type OrderRow = {
  id: number; created_at: number; subtotal: number; discount: number; total: number | null; shipping_cost: number | null; balance_used: number; name: string; email: string
  region_label: string; pickup: number; customer_code: string | null; customer_name: string | null; shipping_off: number; gone: number; given_back: number
}
type ItemRow = { order_id: number; product_code: string | null; name: string; variant: string; price: number; cost: number | null; qty: number }

export const timeZoneOf = (sql: SqlStorage) => getSetting(sql, 'shopkit.timezone')

export function salesReport(sql: SqlStorage, query: ReportQuery): SalesReport {
  const timeZone = timeZoneOf(sql)
  const start = dayStart(query.from, timeZone), end = dayStart(addDays(query.to, 1), timeZone)
  const where = `o.created_at >= ? AND o.created_at < ? AND ${PAYMENT_WHERE[query.payment]} AND ${SHIPPING_WHERE[query.shipping]}
    ${query.method === 'all' ? '' : `AND ${ORDER_METHOD_SQL} = '${query.method}'`} ${query.label === null ? '' : `AND ${hasLabelSql('o.id')}`}`
  const args = query.label === null ? [start, end] : [start, end, query.label]
  const orders = sql.exec<OrderRow>(`SELECT o.id, o.created_at, o.subtotal, o.discount, o.total, o.shipping_cost,
      CASE WHEN o.balance_state = 'held' THEN o.balance_used ELSE 0 END AS balance_used, o.name, o.email, o.region_label, o.pickup,
      c.code AS customer_code, trim(c.first_name || ' ' || c.last_name) AS customer_name,
      (SELECT coalesce(sum(d.amount), 0) FROM shopkit_order_discounts d WHERE d.order_id = o.id AND d.shipping = 1) AS shipping_off,
      -- Products refunded on their own (a PO List's product the store did not make) are not sales.
      (SELECT coalesce(sum(g.price * g.qty), 0) FROM shopkit_order_items g WHERE g.order_id = o.id AND g.refund_amount IS NOT NULL) AS gone,
      (SELECT coalesce(sum(g.refund_amount), 0) FROM shopkit_order_items g WHERE g.order_id = o.id) AS given_back
    FROM shopkit_orders o LEFT JOIN shopkit_customers c ON c.id = o.customer_id WHERE ${where} ORDER BY o.created_at`, ...args).toArray()
  const items = sql.exec<ItemRow>(`SELECT i.order_id, p.code AS product_code, i.name, i.variant, i.price, i.cost, i.qty FROM shopkit_order_items i
    JOIN shopkit_orders o ON o.id = i.order_id LEFT JOIN shopkit_products p ON p.id = i.product_id WHERE i.refund_amount IS NULL AND ${where} ORDER BY i.order_id, i.position`, ...args).toArray()
  const byOrder = new Map<number, ItemRow[]>()
  for (const item of items) byOrder.set(item.order_id, [...(byOrder.get(item.order_id) ?? []), item])

  const bucket = daysBetween(query.from, query.to) > 62 ? 'month' : 'day'
  const keyOf = (ms: number) => bucket === 'day' ? dayIn(ms, timeZone) : dayIn(ms, timeZone).slice(0, 7)
  const series = new Map<string, ReportPoint>()
  for (let day = query.from; day <= query.to; day = addDays(day, 1)) {
    const key = bucket === 'day' ? day : day.slice(0, 7)
    if (!series.has(key)) series.set(key, { key, value: 0, orders: 0 })
  }
  const groups = { byProduct: new Map<string, ReportRow & { seen: Set<number> }>(), byVariation: new Map<string, ReportRow & { seen: Set<number> }>(),
    byCustomer: new Map<string, ReportRow & { seen: Set<number> }>(), byProvince: new Map<string, ReportRow & { seen: Set<number> }>() }
  const add = (group: keyof typeof groups, key: string, label: string, orderId: number, value: number, qty: number) => {
    const row = groups[group].get(key) ?? { key, label, value: 0, qty: 0, orders: 0, seen: new Set<number>() }
    row.qty += qty
    if (!row.seen.has(orderId)) { row.seen.add(orderId); row.orders++ }
    row.value += query.data === 'orders' ? 0 : value
    groups[group].set(key, row)
  }
  const totals = { value: 0, orders: 0, qty: 0, total: 0, products: 0, profit: 0, balanceUsed: 0 }

  for (const o of orders) {
    const all = byOrder.get(o.id) ?? []
    const lines = query.product ? all.filter((i) => i.product_code === query.product) : all
    if (!lines.length && query.product) continue
    const productOff = o.discount - o.shipping_off
    const share = o.subtotal > 0 ? (o.subtotal - productOff) / o.subtotal : 0
    const priced = lines.map((i) => {
      const products = i.price * i.qty * share
      return { ...i, products, profit: i.cost === null ? 0 : (i.price - i.cost) * i.qty - i.price * i.qty * (1 - share) }
    })
    const sum = (key: 'products' | 'profit') => priced.reduce((s, i) => s + i[key], 0)
    const products = query.product ? sum('products') : (o.subtotal - o.gone) * share
    const profit = sum('profit')
    const total = query.product ? products : (o.total ?? o.subtotal - o.discount + (o.shipping_cost ?? 0)) - o.given_back
    const value = { products, total, profit, orders: 1 }[query.data]
    const qty = lines.reduce((s, i) => s + i.qty, 0)
    totals.value += value; totals.orders++; totals.qty += qty; totals.total += total; totals.products += products; totals.profit += profit
    if (!query.product) totals.balanceUsed += o.balance_used
    const point = series.get(keyOf(o.created_at))
    if (point) { point.value += value; point.orders++ }
    for (const i of priced) {
      const itemValue = query.data === 'profit' ? i.profit : i.products
      const code = i.product_code ?? `x:${i.name}`
      add('byProduct', code, i.name, o.id, itemValue, i.qty)
      add('byVariation', `${code}|${i.variant}`, i.variant ? `${i.name} · ${i.variant}` : i.name, o.id, itemValue, i.qty)
    }
    const customerKey = o.customer_code ?? `guest:${o.email || o.name}`
    add('byCustomer', customerKey, o.customer_name || o.name, o.id, value, qty)
    const province = o.pickup ? 'Ambil di Toko' : provinceOf(o.region_label)
    add('byProvince', province, province, o.id, value, qty)
  }
  const rows = (group: keyof typeof groups) => [...groups[group].values()]
    .map(({ seen: _seen, ...row }) => ({ ...row, value: query.data === 'orders' ? row.orders : Math.round(row.value) }))
    .sort((a, b) => b.value - a.value || b.qty - a.qty).slice(0, BREAKDOWN_ROWS)
  return {
    query, bucket,
    series: [...series.values()].map((p) => ({ ...p, value: Math.round(p.value) })),
    totals: { ...totals, value: Math.round(totals.value), total: Math.round(totals.total), products: Math.round(totals.products), profit: Math.round(totals.profit), balanceUsed: Math.round(totals.balanceUsed) },
    byProduct: rows('byProduct'), byVariation: rows('byVariation'), byCustomer: rows('byCustomer'), byProvince: rows('byProvince'),
  }
}

/** Home: today's and this week's sales (Harga Total of orders that did not fail), and orders needing action. */
export function homeFigures(sql: SqlStorage, now = Date.now()): HomeFigures {
  const timeZone = timeZoneOf(sql)
  const today = dayIn(now, timeZone)
  // The week starts on Monday, as in Indonesia's calendars.
  const weekday = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7
  const sales = (fromDay: string) => {
    const r = sql.exec<{ total: number; orders: number; balance_used: number }>(`SELECT coalesce(sum(coalesce(total, subtotal - discount + coalesce(shipping_cost, 0))
        - (SELECT coalesce(sum(refund_amount), 0) FROM shopkit_order_items i WHERE i.order_id = o.id)), 0) AS total, count(*) AS orders,
        coalesce(sum(CASE WHEN balance_state = 'held' THEN balance_used ELSE 0 END), 0) AS balance_used
      FROM shopkit_orders o WHERE created_at >= ? AND ${PAYMENT_WHERE.valid}`, dayStart(fromDay, timeZone)).one()
    return { total: r.total, orders: r.orders, balanceUsed: r.balance_used }
  }
  const count = (where: string) => sql.exec<{ n: number }>(`SELECT count(*) AS n FROM shopkit_orders WHERE ${where}`).one().n
  return {
    today: sales(today), week: sales(addDays(today, -weekday)),
    needs: {
      confirmable: count(`payment_status = 'confirmable'`),
      // As the order list's Belum Dikirim tab: paid, Refund Ditolak, or Bayar di Tempat, not packed or sent.
      unshipped: count(`payment_status IN ${SHIPPABLE_PAYMENT_SQL} AND shipping_status = 'unshipped'`),
      refund: count(`payment_status = 'refund_requested'`),
    },
  }
}

/** The store's date now, for the report's default period. */
export const today = (sql: SqlStorage) => dayIn(Date.now(), timeZoneOf(sql))
