import type { ListPage } from '@/features/list/contract'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { CALLBACK_BACKOFF_MS, CALLBACK_MAX_SENDS, type CallbackDelivery, type CallbackEvent } from './contract'

// Runs inside the Db Durable Object. The queue lives in gb_callbacks; sending happens in deliver.ts.
// A row is claimed by moving next_attempt_at forward by a lease before it is sent, so the alarm and an
// immediate send (test.ping) never send the same row at the same time. If a sender dies, the lease
// runs out and the alarm picks the row up again.

export const CLAIM_LEASE_MS = 60_000

export type DueCallback = {
  delivery_id: string
  event: CallbackEvent
  payload: string
  callback_url: string | null
  callback_secret_sealed: string | null
}

type InvoiceFields = { id: string; merchant_id: string; total: number; base_amount: number; unique_code: number; label: string; paid_at: number | null }

/** Body of invoice.paid / invoice.expired, in the field order of the kriskris guide (delivery_id is added on enqueue). */
export function invoiceEventPayload(event: 'invoice.paid' | 'invoice.expired', invoice: InvoiceFields) {
  return {
    invoice_id: invoice.id, merchant_id: invoice.merchant_id, amount: invoice.total, base_amount: invoice.base_amount,
    unique_code: invoice.unique_code, label: invoice.label,
    ...(event === 'invoice.paid'
      ? { status: 'paid', paid_at: new Date(invoice.paid_at ?? 0).toISOString() }
      : { status: 'expired' }),
  }
}

/**
 * Adds a delivery. The stored payload is the exact body that is sent and signed on every attempt.
 * With `claim`, the row is leased to the caller, who sends it right away and records the result.
 */
export function enqueueCallback(sql: SqlStorage, merchantId: string, invoiceId: string | null, event: CallbackEvent, fields: Record<string, unknown>, now: number, deliveryId: string, claim = false) {
  const payload = JSON.stringify({ event, delivery_id: deliveryId, ...fields })
  sql.exec(`INSERT INTO gb_callbacks (delivery_id, merchant_id, invoice_id, event, payload, next_attempt_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    deliveryId, merchantId, invoiceId, event, payload, claim ? now + CLAIM_LEASE_MS : now, now)
  return claim ? claimById(sql, deliveryId) : null
}

const DUE_SELECT = `SELECT gb_callbacks.delivery_id, gb_callbacks.event, gb_callbacks.payload, gb_merchants.callback_url, gb_merchants.callback_secret_sealed
  FROM gb_callbacks JOIN gb_merchants ON gb_merchants.id = gb_callbacks.merchant_id`

const claimById = (sql: SqlStorage, deliveryId: string) => sql.exec<DueCallback>(`${DUE_SELECT} WHERE gb_callbacks.delivery_id = ?`, deliveryId).one()

/** Leases up to `limit` due deliveries to the caller, oldest first. */
export function claimDueCallbacks(sql: SqlStorage, now: number, limit: number): DueCallback[] {
  const due = sql.exec<DueCallback>(`${DUE_SELECT} WHERE gb_callbacks.delivered_at IS NULL AND gb_callbacks.next_attempt_at <= ?
    ORDER BY gb_callbacks.next_attempt_at LIMIT ?`, now, limit).toArray()
  for (const row of due) sql.exec('UPDATE gb_callbacks SET next_attempt_at = ? WHERE delivery_id = ?', now + CLAIM_LEASE_MS, row.delivery_id)
  return due
}

/** Records one send. 2xx is delivered; anything else schedules the next retry, or gives up after the last one. */
export function recordAttempt(sql: SqlStorage, deliveryId: string, status: number, now: number) {
  const row = sql.exec<{ attempts: number }>('SELECT attempts FROM gb_callbacks WHERE delivery_id = ? AND delivered_at IS NULL', deliveryId).toArray()[0]
  if (!row) return
  const attempts = row.attempts + 1
  const delivered = status >= 200 && status < 300
  const next = delivered || attempts >= CALLBACK_MAX_SENDS ? null : now + CALLBACK_BACKOFF_MS[attempts - 1]!
  sql.exec('UPDATE gb_callbacks SET attempts = ?, last_status = ?, delivered_at = ?, next_attempt_at = ? WHERE delivery_id = ?',
    attempts, status, delivered ? now : null, next, deliveryId)
}

export const nextCallbackAt = (sql: SqlStorage) =>
  sql.exec<{ at: number | null }>('SELECT min(next_attempt_at) AS at FROM gb_callbacks WHERE delivered_at IS NULL').one().at

/** Puts a delivery that gave up back in the queue for one more send now. */
export function retryCallback(sql: SqlStorage, userId: number, merchantId: string, deliveryId: string, now: number): boolean {
  return sql.exec(`UPDATE gb_callbacks SET next_attempt_at = ?, attempts = min(attempts, ?) WHERE delivery_id = ? AND merchant_id = ? AND delivered_at IS NULL AND next_attempt_at IS NULL
    AND merchant_id IN (SELECT id FROM gb_merchants WHERE user_id = ?) RETURNING delivery_id`, now, CALLBACK_MAX_SENDS - 1, deliveryId, merchantId, userId).toArray().length !== 0
}

const CALLBACK_LIST: ListSpec = {
  search: 'invoice_id',
  sort: { created_at: 'created_at', attempts: 'attempts' },
  defaultSort: '-created_at',
  tieBreaker: 'delivery_id',
  facets: {
    event: { column: 'event', values: { 'invoice.paid': 'invoice.paid', 'invoice.expired': 'invoice.expired', 'test.ping': 'test.ping' } },
    state: { column: "CASE WHEN delivered_at IS NOT NULL THEN 'delivered' WHEN next_attempt_at IS NULL THEN 'failed' ELSE 'pending' END", values: { delivered: 'delivered', pending: 'pending', failed: 'failed' } },
  },
}

/** Dashboard list of one merchant's deliveries; null when the merchant is not the user's. */
export function listCallbacks(sql: SqlStorage, userId: number, merchantId: string, search: string): ListPage<CallbackDelivery> | null {
  if (!sql.exec('SELECT 1 FROM gb_merchants WHERE id = ? AND user_id = ?', merchantId, userId).toArray().length) return null
  return listPage<CallbackDelivery>(sql, 'gb_callbacks', 'delivery_id, event, invoice_id, attempts, last_status, delivered_at, next_attempt_at, created_at',
    CALLBACK_LIST, parseListQuery(new URLSearchParams(search), CALLBACK_LIST), { where: 'merchant_id = ?', params: [merchantId] })
}
