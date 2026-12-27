// "Tidak bisa hadir" (SPEC: "Moving or cancelling a date"): the buyer ends an order whose date moved, and says where the
// money should go. The destination is private: only `refundTarget`, behind an admin route, reads it. Runs inside the
// Durable Object; a check and the write that depends on it are one synchronous call, so a second request finds the
// order no longer active and nothing counts twice.
import { DO_STOCK_TTL_MS, eventCacheOf } from './cache'
import type { OrderStatus, PublicOrder, RefundTarget, WaitingRefunds } from './contract'
import { effectiveStatus, log, orderRow, type OrderRow } from './checkout'
import { rupiah } from './format'
import { queueOrderMail } from './mails'
import { changesOf, noticeFor, refundable, type OrderNotice } from './notices'

const NOW = `strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`

/** Whether the buyer may (still) say they cannot attend. Null when it was not offered to them. */
export function declineOf(sql: SqlStorage, order: OrderRow, status: OrderStatus, notice: OrderNotice | null, now: string): PublicOrder['decline'] {
  if (!notice?.refund_until || (status !== 'completed' && status !== 'awaiting_transfer')) return null
  const entered = sql.exec(`SELECT 1 FROM event_attendees a WHERE a.order_id = ? AND a.status = 'active'
    AND (SELECT c.action FROM event_checkins c WHERE c.attendee_id = a.id ORDER BY c.id DESC LIMIT 1) = 'in' LIMIT 1`, order.id).toArray().length > 0
  return { state: entered ? 'checked_in' : notice.refund_until <= now ? 'passed' : 'open', until: notice.refund_until, refund: refundable(order) }
}

/** Ends the whole order. Money to return needs `target`. Returns the order's new status, an error message, or null. */
export function declineOrder(sql: SqlStorage, code: string, token: string, target: RefundTarget | null, now = new Date().toISOString()): { status: OrderStatus } | string | null {
  const order = orderRow(sql, code, token)
  if (!order) return null
  const status = effectiveStatus(order, now)
  if (status !== 'completed' && status !== 'awaiting_transfer') return 'Pesanan ini sudah tidak aktif.'
  const date = sql.exec<{ starts_at: string; ends_at: string }>('SELECT starts_at, ends_at FROM event_dates WHERE id = ?', order.date_id).one()
  const notice = noticeFor(changesOf(sql, order.date_id), order.id, date)
  const decline = declineOf(sql, order, status, notice, now)
  if (!notice || !decline) return 'Pesanan ini tidak bisa dibatalkan di sini. Hubungi penyelenggara.'
  if (decline.state === 'checked_in') return 'Tiket pesanan ini sudah dipakai masuk. Hubungi penyelenggara.'
  if (decline.state === 'passed') return 'Batas waktunya sudah lewat. Hubungi penyelenggara.'
  if (decline.refund > 0 && !target) return 'Isi rekening atau e-wallet tujuan pengembalian uang.'
  const next = decline.refund > 0 ? 'needs_refund' : 'cancelled'
  sql.exec(`UPDATE event_orders SET status = ?, reserved_until = NULL, date_change_id = ?, updated_at = ${NOW} WHERE id = ?`, next, notice.change_id, order.id)
  log(sql, order.id, 'declined', 'pembeli', decline.refund > 0 ? `${rupiah(decline.refund)} perlu dikembalikan` : 'Tidak ada uang yang perlu dikembalikan')
  if (decline.refund > 0) insertTarget(sql, order.id, target!)
  queueOrderMail(sql, order.id, decline.refund > 0 ? 'refund_requested' : 'cancelled')
  return { status: next }
}

const insertTarget = (sql: SqlStorage, orderId: number, target: RefundTarget) =>
  sql.exec('INSERT INTO event_refund_targets (order_id, bank, number, holder) VALUES (?, ?, ?, ?)', orderId, target.bank, target.number, target.holder)

export const hasTarget = (sql: SqlStorage, orderId: number) => sql.exec('SELECT 1 FROM event_refund_targets WHERE order_id = ?', orderId).toArray().length > 0

/** The buyer of any order that waits for a refund says where to send it, once: people they share the link with cannot change it. */
export function saveTarget(sql: SqlStorage, code: string, token: string, target: RefundTarget): true | string | null {
  const order = orderRow(sql, code, token)
  if (!order) return null
  if (order.status !== 'needs_refund' || refundable(order) === 0) return 'Pesanan ini tidak menunggu pengembalian uang.'
  if (hasTarget(sql, order.id)) return 'Tujuan pengembalian sudah diisi. Hubungi penyelenggara untuk mengubahnya.'
  insertTarget(sql, order.id, target)
  log(sql, order.id, 'refund_target', 'pembeli')
  return true
}

/** For Pengelola only. `target` null: the buyer has not filled it in. Null when the order is not this event's. */
export function refundTarget(sql: SqlStorage, eventId: number, orderId: number): { target: RefundTarget | null } | null {
  if (!sql.exec('SELECT 1 FROM event_orders WHERE id = ? AND event_id = ?', orderId, eventId).toArray().length) return null
  return { target: sql.exec<RefundTarget>('SELECT bank, number, holder FROM event_refund_targets WHERE order_id = ?', orderId).toArray()[0] ?? null }
}

/** The money is back, or the order is closed: the destination is no longer needed. */
export const dropTarget = (sql: SqlStorage, orderId: number) => sql.exec('DELETE FROM event_refund_targets WHERE order_id = ?', orderId)

/**
 * The events with orders that wait for a refund, archived ones too: the money is still owed. Reads two index and table
 * rows per waiting order (never the other orders), and only after a write: the answer stays in memory in between.
 */
export function waitingRefunds(sql: SqlStorage, nowMs = Date.now()): WaitingRefunds[] {
  const cache = eventCacheOf(sql)
  if (cache.refunds && cache.refunds.expiresAt > nowMs) return cache.refunds.value
  const value = sql.exec<WaitingRefunds>(`SELECT o.event_id, e.title, count(*) AS orders, SUM(CASE WHEN o.paid_at IS NULL THEN 0 ELSE max(0, o.total - o.refunded) END) AS total
    FROM event_orders o INDEXED BY event_orders_hold CROSS JOIN events e ON e.id = o.event_id
    WHERE o.status = 'needs_refund' GROUP BY o.event_id ORDER BY e.title COLLATE NOCASE, o.event_id`).toArray()
  cache.refunds = { value, expiresAt: nowMs + DO_STOCK_TTL_MS }
  return value
}
