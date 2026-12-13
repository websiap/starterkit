// Digital products in orders (runs in the Durable Object): which items are digital, and whether an order ships anything.

/**
 * Marks an order's items digital from their products, after staff wrote them (drafts, Edit Order). An order whose
 * items are all digital has nothing to ship ('none'); one that still had nothing shipped goes back to 'unshipped'
 * when a physical item joins it. Statuses past 'unshipped' are left alone.
 */
export function markDigitalItems(sql: SqlStorage, orderId: number): void {
  sql.exec(`UPDATE shopkit_order_items SET digital = coalesce((SELECT digital FROM shopkit_products p WHERE p.id = product_id), 0) WHERE order_id = ?`, orderId)
  const { items, physical } = sql.exec<{ items: number; physical: number }>(
    'SELECT count(*) AS items, coalesce(sum(digital = 0), 0) AS physical FROM shopkit_order_items WHERE order_id = ?', orderId).one()
  if (items > 0 && physical === 0) sql.exec(`UPDATE shopkit_orders SET shipping_status = 'none' WHERE id = ? AND shipping_status = 'unshipped'`, orderId)
  else if (physical > 0) sql.exec(`UPDATE shopkit_orders SET shipping_status = 'unshipped' WHERE id = ? AND shipping_status = 'none'`, orderId)
}
