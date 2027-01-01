// Single entry point ("one door") that keeps `shopkit_turnover` and (from 16b) `shopkit_point_entries` in step with
// each order. Runs synchronously inside the Durable Object transaction of the change that caused it; never starts its
// own transaction and never awaits.
import { getSetting } from '@/features/settings/server'
import { hasAnyOrderAffiliate, settleCommission } from './commissions'
import type { PaymentStatus, ShippingStatus } from './order'
import { refundableTotalOf } from './payment'
import { closeCustomerPeriod, findOrCreatePeriod, isPeriodPastClosing, periodOf, settlePoints, shouldEarnPoints } from './points'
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
  balance_used: number
  balance_state: 'none' | 'held' | 'returned'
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

export type SettleOptions = {
  /** Set only by the `count` job when switching points on: may enable earning on existing rows paid on/after this day. */
  countFrom?: string
}

/**
 * Reconciles one order's row in `shopkit_turnover` and its customer's points in the order's period.
 * Writes only when inserting a new row or when something differs. Returns true when turnover was written.
 */
export function settleOrder(sql: SqlStorage, orderId: number, now = Date.now(), options: SettleOptions = {}): boolean {
  const order = sql.exec<OrderRow>(
    `SELECT id, customer_id, paid_at, payment_status, shipping_status, subtotal, shipping_cost, unique_code, total, balance_used, balance_state, refund_amount
     FROM shopkit_orders WHERE id = ?`,
    orderId,
  ).toArray()[0]
  if (!order) return false
  // Unpaid orders still update their affiliate commission row (Menunggu pembayaran / Batal).
  if (order.paid_at === null) {
    return hasAnyOrderAffiliate(sql) ? settleCommission(sql, orderId, now) : false
  }

  let existing = sql.exec<TurnoverRow>(
    `SELECT order_id, customer_id, group_id, paid_day, net, earns, period_id, ready_at, ready
     FROM shopkit_turnover WHERE order_id = ?`,
    orderId,
  ).toArray()[0]
  // No customer and no prior turnover row: still settle affiliate commission for guests with customer_id = NULL.
  if (order.customer_id === null && !existing) {
    return hasAnyOrderAffiliate(sql) ? settleCommission(sql, orderId, now) : false
  }

  const timeZone = getSetting(sql, 'shopkit.timezone')
  const today = dayIn(now, timeZone)

  // If the order's period is past its closing day and the alarm has not closed it yet, close this customer first
  // so waiting orders move to the new period and post-closing refunds do not alter closed-period points.
  if (existing && existing.earns === 1 && existing.period_id !== null && existing.customer_id !== null) {
    const period = periodOf(sql, existing.period_id)
    if (period && isPeriodPastClosing(period, today)) {
      closeCustomerPeriod(sql, existing.customer_id, period, now)
      existing = sql.exec<TurnoverRow>(
        `SELECT order_id, customer_id, group_id, paid_day, net, earns, period_id, ready_at, ready
         FROM shopkit_turnover WHERE order_id = ?`,
        orderId,
      ).toArray()[0]
    }
  }

  const arrivalDays = getSetting(sql, 'shopkit.arrivalDays')
  const waitDays = getSetting(sql, 'shopkit.waitDays')
  const pointsWhen = getSetting(sql, 'shopkit.pointsWhen')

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
    total: refundableTotalOf(order.total, order.balance_used, order.balance_state) ?? 0,
    refunds: (order.refund_amount ?? 0) + itemRefunds,
  })

  // Determine fixed values (group_id, paid_day, earns, period_id). The `count` job is the sole exception that may
  // flip an existing non-earning row to earning (preserving its stored group_id and never touching closed periods).
  const paidDay = existing ? existing.paid_day : dayIn(order.paid_at, timeZone)
  const groupId = existing
    ? existing.group_id
    : (sql.exec<{ g: number | null }>('SELECT reseller_group_id AS g FROM shopkit_customers WHERE id = ?', order.customer_id).toArray()[0]?.g ?? null)

  let earns = existing ? existing.earns : 0
  let periodId = existing ? existing.period_id : null

  if (!existing && order.customer_id !== null) {
    if (shouldEarnPoints(sql, order.customer_id, groupId, paidDay, options.countFrom)) {
      earns = 1
      periodId = findOrCreatePeriod(sql, paidDay).id
    }
  } else if (existing && options.countFrom !== undefined && existing.earns === 0 && existing.customer_id !== null && paidDay >= options.countFrom) {
    if (shouldEarnPoints(sql, existing.customer_id, groupId, paidDay, options.countFrom)) {
      const targetPeriod = findOrCreatePeriod(sql, paidDay)
      if (targetPeriod.closed_at === null && !isPeriodPastClosing(targetPeriod, today)) {
        earns = 1
        periodId = targetPeriod.id
      }
    }
  }

  let nextReadyAt: number | null
  let nextReady: 0 | 1
  if (existing && existing.ready === 1) {
    nextReadyAt = existing.ready_at
    nextReady = 1
  } else if (existing && existing.ready_at !== null && existing.ready_at <= now) {
    // It became ready before this change (even if the alarm ran late): lock it in as ready.
    nextReadyAt = existing.ready_at
    nextReady = 1
  } else if (earns === 1 && pointsWhen === 'paid') {
    nextReadyAt = order.paid_at
    nextReady = order.paid_at <= now ? 1 : 0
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

  let wrote = false
  if (!existing) {
    sql.exec(
      `INSERT INTO shopkit_turnover (order_id, customer_id, group_id, paid_day, net, earns, period_id, ready_at, ready)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      orderId, order.customer_id, groupId, paidDay, net, earns, periodId, nextReadyAt, nextReady,
    )
    wrote = true
  } else if (
    existing.net !== net ||
    existing.ready_at !== nextReadyAt ||
    existing.ready !== nextReady ||
    existing.earns !== earns ||
    existing.period_id !== periodId
  ) {
    sql.exec(
      'UPDATE shopkit_turnover SET net = ?, earns = ?, period_id = ?, ready_at = ?, ready = ? WHERE order_id = ?',
      net, earns, periodId, nextReadyAt, nextReady, orderId,
    )
    wrote = true
  }

  const activeCustomer = existing ? existing.customer_id : order.customer_id
  if (earns === 1 && periodId !== null && activeCustomer !== null) {
    settlePoints(sql, activeCustomer, periodId, orderId, now)
  }
  if (hasAnyOrderAffiliate(sql) && settleCommission(sql, orderId, now, { precomputedNet: net })) wrote = true

  return wrote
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
      dayStart(options.fromDay, getSetting(sql, 'shopkit.timezone')), afterId, limit,
    ).toArray()
    : sql.exec<{ id: number }>(
      'SELECT id FROM shopkit_orders WHERE paid_at IS NOT NULL AND id > ? ORDER BY id ASC LIMIT ?',
      afterId, limit,
    ).toArray()
  for (const row of rows) settleOrder(sql, row.id, now)
  return { lastId: rows.at(-1)?.id ?? null, count: rows.length, done: rows.length < limit }
}
