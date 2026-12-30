// Single entry point ("one door") that keeps `shopkit_turnover` in step with each order. Runs synchronously inside
// the Durable Object transaction of the change that caused it; never starts its own transaction and never awaits.
import { getSetting } from '@/features/settings/server'
import type { PaymentStatus, ShippingStatus } from './order'
import { dayIn, dayStart } from './report'
import { arrivedDay, netOf, readyAt } from './turnover'

type OrderRow = {
  id: number
  customer_id: number | null
  paid_at: number | null
  payment_status: PaymentStatus
  shipping_status: ShippingStatus
  subtotal: number
  shipping_cost: number | null
  unique_code: number
  total: number | null
  refund_amount: number | null
}

type TurnoverRow = {
  order_id: number
  customer_id: number | null
  group_id: number | null
  paid_day: string
  net: number
  earns: number
  period_id: number | null
  ready_at: number | null
  ready: number
}

/**
 * Reconciles one order's row in `shopkit_turnover`. Writes only when inserting a new row or when `net`, `ready_at`,
 * or `ready` differs from what is stored. Returns true when a write was performed.
 */
export function settleOrder(sql: SqlStorage, orderId: number, now = Date.now()): boolean {
  const order = sql.exec<OrderRow>(
    `SELECT id, customer_id, paid_at, payment_status, shipping_status, subtotal, shipping_cost, unique_code, total, refund_amount
     FROM shopkit_orders WHERE id = ?`,
    orderId,
  ).toArray()[0]
  if (!order || order.paid_at === null) return false

  const existing = sql.exec<TurnoverRow>(
    `SELECT order_id, customer_id, group_id, paid_day, net, earns, period_id, ready_at, ready
     FROM shopkit_turnover WHERE order_id = ?`,
    orderId,
  ).toArray()[0]
  // No customer and no prior row: nothing to track. A row whose customer was deleted keeps following its order.
  if (order.customer_id === null && !existing) return false

  const timeZone = getSetting(sql, 'shopkit.timezone') as string
  const arrivalDays = getSetting(sql, 'shopkit.arrivalDays') as number
  const waitDays = getSetting(sql, 'shopkit.waitDays') as number

  const discounts = sql.exec<{ product_discount: number; shipping_discount: number }>(
    `SELECT coalesce(sum(CASE WHEN shipping = 0 THEN amount ELSE 0 END), 0) AS product_discount,
            coalesce(sum(CASE WHEN shipping = 1 THEN amount ELSE 0 END), 0) AS shipping_discount
     FROM shopkit_order_discounts WHERE order_id = ?`,
    orderId,
  ).one()
  const itemRefunds = sql.exec<{ n: number }>(
    'SELECT coalesce(sum(refund_amount), 0) AS n FROM shopkit_order_items WHERE order_id = ?',
    orderId,
  ).one().n

  const net = netOf({
    subtotal: order.subtotal,
    productDiscount: discounts.product_discount,
    shippingCost: order.shipping_cost ?? 0,
    shippingDiscount: discounts.shipping_discount,
    uniqueCode: order.unique_code,
    total: order.total ?? 0,
    refunds: (order.refund_amount ?? 0) + itemRefunds,
  })

  let nextReadyAt: number | null
  let nextReady: 0 | 1
  if (existing && existing.ready === 1) {
    nextReadyAt = existing.ready_at
    nextReady = 1
  } else if (existing && existing.ready_at !== null && existing.ready_at <= now) {
    // It became ready before this change (even if the alarm ran late): lock it in as ready.
    nextReadyAt = existing.ready_at
    nextReady = 1
  } else {
    const deliveredAt = order.shipping_status === 'delivered'
      ? sql.exec<{ at: number | null }>(`SELECT max(at) AS at FROM shopkit_order_events WHERE order_id = ? AND type = 'delivered'`, orderId).one().at
      : null
    const lastShippedAt = order.shipping_status === 'shipped'
      ? sql.exec<{ at: number | null }>('SELECT max(created_at) AS at FROM shopkit_shipments WHERE order_id = ?', orderId).one().at
      : null
    const returnReceivedAt = order.shipping_status === 'return_received'
      ? sql.exec<{ at: number | null }>('SELECT received_at AS at FROM shopkit_returns WHERE order_id = ?', orderId).toArray()[0]?.at ?? null
      : null
    const refundedAt = order.payment_status === 'refunded' && (order.shipping_status === 'unshipped' || order.shipping_status === 'packed' || order.shipping_status === 'partial')
      ? sql.exec<{ at: number | null }>(`SELECT max(at) AS at FROM shopkit_order_events WHERE order_id = ? AND type = 'refunded'`, orderId).one().at
      : null

    const arrived = arrivedDay({
      paymentStatus: order.payment_status,
      shippingStatus: order.shipping_status,
      paidAt: order.paid_at,
      deliveredAt,
      lastShippedAt,
      returnReceivedAt,
      refundedAt,
    }, timeZone, arrivalDays)
    nextReadyAt = readyAt(arrived, timeZone, waitDays)
    nextReady = nextReadyAt !== null && nextReadyAt <= now ? 1 : 0
  }

  if (!existing) {
    const groupId = sql.exec<{ g: number | null }>('SELECT reseller_group_id AS g FROM shopkit_customers WHERE id = ?', order.customer_id).toArray()[0]?.g ?? null
    const paidDay = dayIn(order.paid_at, timeZone)
    sql.exec(
      `INSERT INTO shopkit_turnover (order_id, customer_id, group_id, paid_day, net, earns, period_id, ready_at, ready)
       VALUES (?, ?, ?, ?, ?, 0, NULL, ?, ?)`,
      orderId, order.customer_id, groupId, paidDay, net, nextReadyAt, nextReady,
    )
    return true
  }

  if (existing.net === net && existing.ready_at === nextReadyAt && existing.ready === nextReady) return false
  sql.exec(
    'UPDATE shopkit_turnover SET net = ?, ready_at = ?, ready = ? WHERE order_id = ?',
    net, nextReadyAt, nextReady, orderId,
  )
  return true
}

export type RecountOptions = { afterId?: number; limit?: number; fromDay?: string }

/**
 * Settles a batch of paid orders in ascending id order. Returns the last processed id (or null when empty), how many
 * orders were visited, and whether the scan reached the end.
 */
export function recount(sql: SqlStorage, options: RecountOptions = {}, now = Date.now()): { lastId: number | null; count: number; done: boolean } {
  const afterId = options.afterId ?? 0
  const limit = Math.max(1, Math.min(1000, options.limit ?? 200))
  const rows = options.fromDay
    ? sql.exec<{ id: number }>(
      'SELECT id FROM shopkit_orders WHERE paid_at IS NOT NULL AND paid_at >= ? AND id > ? ORDER BY id ASC LIMIT ?',
      dayStart(options.fromDay, getSetting(sql, 'shopkit.timezone') as string), afterId, limit,
    ).toArray()
    : sql.exec<{ id: number }>(
      'SELECT id FROM shopkit_orders WHERE paid_at IS NOT NULL AND id > ? ORDER BY id ASC LIMIT ?',
      afterId, limit,
    ).toArray()
  for (const row of rows) settleOrder(sql, row.id, now)
  return { lastId: rows.at(-1)?.id ?? null, count: rows.length, done: rows.length < limit }
}
