// Pre Order, server side: whether the store offers it, products as the storefront sells them, and the estimate each
// order item keeps. Runs only inside the Durable Object.
import { getSetting } from '@/features/settings/server'
import type { Product } from './contract'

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

