// Digital products in orders (runs in the Durable Object): which items are digital, whether an order ships anything,
// and delivery once paid.
import type { DigitalFile } from './contract'
import { queueOrderMail, type Notify } from './notifications'
import { isPaidActive } from './order'
import { digitalFilesOf } from './products'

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

/** One digital product of an order, as the buyer gets it: its files and links today (staff may update them) and its note. */
export type OrderDigital = { name: string; files: DigitalFile[]; note: string }

/** The digital products an order holds, in item order, read from the products as they are now. */
export function orderDigital(sql: SqlStorage, orderId: number): OrderDigital[] {
  return sql.exec<{ product_id: number; name: string; digital_note: string }>(`SELECT i.product_id, min(i.name) AS name, p.digital_note
    FROM shopkit_order_items i JOIN shopkit_products p ON p.id = i.product_id
    WHERE i.order_id = ? AND i.digital = 1 GROUP BY i.product_id ORDER BY min(i.position)`, orderId).toArray()
    .map((row) => ({ name: row.name, files: digitalFilesOf(sql, row.product_id), note: row.digital_note }))
}

export const downloadPath = (number: string, secret: string, key: string) => `/invoice/${number}/digital/${key}?s=${encodeURIComponent(secret)}`

/** The `{{ digital_products }}` text: each product with its download links, links, and note. */
export function digitalText(products: OrderDigital[], origin: string, number: string, secret: string): string {
  return products.map((p) => [p.name, ...p.files.map((f) => `- ${f.name}: ${f.kind === 'file' ? origin + downloadPath(number, secret, f.key) : f.url}`),
    ...(p.note ? [p.note] : [])].join('\n')).join('\n\n')
}

type PaidRow = { id: number; number: string; secret: string; payment_status: string }

/**
 * Sends a paid order's digital products: queues the Produk Digital email and records when. Called when the order
 * becomes Terbayar and when staff resend. False when there is nothing to send (no digital item, not paid).
 */
export function deliverDigital(sql: SqlStorage, order: PaidRow, notify: Notify | null, actorId: number | null, resend = false): boolean {
  if (!isPaidActive(order.payment_status)) return false
  const products = orderDigital(sql, order.id)
  if (!products.length) return false
  const now = Date.now()
  const queued = queueOrderMail(sql, 'order_digital', order.number, notify, { digital_products: digitalText(products, notify?.origin ?? '', order.number, order.secret) })
  sql.exec('UPDATE shopkit_orders SET digital_sent_at = ? WHERE id = ?', now, order.id)
  sql.exec(`INSERT INTO shopkit_order_events (order_id, type, detail, actor_id, at) VALUES (?, 'digital_sent', ?, ?, ?)`, order.id,
    `${resend ? 'Produk digital dikirim ulang' : 'Produk digital dikirim'}${queued ? ' lewat email' : ' (email tidak aktif; tersedia di halaman invoice)'}`, actorId, now)
  return true
}

/** Kirim Ulang Produk Digital. Null for an unknown order; 409 when it is not paid or holds no digital product. */
export function resendDigital(sql: SqlStorage, number: string, notify: Notify, actorId: number): { ok: true } | { status: 409; error: string } | null {
  const row = sql.exec<PaidRow>('SELECT id, number, secret, payment_status FROM shopkit_orders WHERE number = ?', number).toArray()[0]
  if (!row) return null
  if (!isPaidActive(row.payment_status)) return { status: 409, error: 'Produk digital dikirim setelah order terbayar.' }
  return deliverDigital(sql, row, notify, actorId, true) ? { ok: true } : { status: 409, error: 'Order ini tidak berisi produk digital.' }
}

/** A file a paid order's buyer may download: its R2 key and name. Null for a wrong secret, an unpaid order, or another file. */
export function digitalDownload(sql: SqlStorage, number: string, secret: string, key: string): { key: string; name: string } | null {
  const row = sql.exec<PaidRow>('SELECT id, number, secret, payment_status FROM shopkit_orders WHERE number = ?', number).toArray()[0]
  if (!row || !secret || row.secret !== secret || !isPaidActive(row.payment_status)) return null
  const file = orderDigital(sql, row.id).flatMap((p) => p.files).find((f) => f.kind === 'file' && f.key === key)
  return file?.kind === 'file' ? { key: file.key, name: file.name } : null
}
