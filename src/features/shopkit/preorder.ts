// Pre Order, server side: whether the store offers it, products as the storefront sells them, and the estimate each
// order item keeps. Runs only inside the Durable Object.
import { getSetting } from '@/features/settings/server'
import type { Product } from './contract'
import { localDate } from './invoice'
import type { OrderPreOrder } from './order'

export const preorderOn = (sql: SqlStorage) => getSetting(sql, 'shopkit.preorder') === true

/** A product as the storefront sells it: with the feature off every product is ready stock (its estimate is kept). */
export function forSale(sql: SqlStorage): (product: Product | null) => Product | null {
  const on = preorderOn(sql)
  return (product) => (product && !on && product.preorder ? { ...product, preorder: null } : product)
}

type Snapshot = { product_id: number | null; preorder_days: number | null; preorder_date: string | null }

/**
 * Copies each item's estimate from its product (none while the feature is off), for orders staff make or edit. Items of
 * a product the order already had keep the estimate it was sold with (`kept`, the items before the edit).
 */
export function markPreorderItems(sql: SqlStorage, orderId: number, kept: Snapshot[] = []): void {
  if (preorderOn(sql)) {
    sql.exec(`UPDATE shopkit_order_items SET preorder_days = p.preorder_days, preorder_date = p.preorder_date
      FROM shopkit_products p WHERE p.id = shopkit_order_items.product_id AND shopkit_order_items.order_id = ?`, orderId)
  } else sql.exec('UPDATE shopkit_order_items SET preorder_days = NULL, preorder_date = NULL WHERE order_id = ?', orderId)
  for (const item of kept) {
    if (item.product_id === null) continue
    sql.exec('UPDATE shopkit_order_items SET preorder_days = ?, preorder_date = ? WHERE order_id = ? AND product_id = ?',
      item.preorder_days, item.preorder_date, orderId, item.product_id)
  }
}


/** SQL: the order `orderId` (an expression) has a pre-order item. */
export const hasPreorderSql = (orderId: string) =>
  `EXISTS (SELECT 1 FROM shopkit_order_items pi WHERE pi.order_id = ${orderId} AND (pi.preorder_days IS NOT NULL OR pi.preorder_date IS NOT NULL))`

/** When a pre-order should be ready, from its longest processing time and latest date. Null without pre-order items. */
export function readyOf(days: number | null, date: string | null, paidAt: number | null, timeZone: string): OrderPreOrder | null {
  if (days === null && date === null) return null
  if (days === null) return { ready: date, days: null }
  if (paidAt === null) return { ready: null, days }
  const paid = localDate(paidAt, timeZone)
  const counted = new Date(Date.UTC(paid.year, paid.month - 1, paid.day + days)).toISOString().slice(0, 10)
  return { ready: date !== null && date > counted ? date : counted, days }
}

/** An order's pre-order estimate (see readyOf). */
export function orderPreorder(sql: SqlStorage, orderId: number, paidAt: number | null): OrderPreOrder | null {
  const row = sql.exec<{ days: number | null; date: string | null }>(
    'SELECT max(preorder_days) AS days, max(preorder_date) AS date FROM shopkit_order_items WHERE order_id = ?', orderId).one()
  return readyOf(row.days, row.date, paidAt, getSetting(sql, 'shopkit.timezone'))
}
