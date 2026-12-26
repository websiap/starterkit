// Apps > Pelacakan: the ids and the mode; and counting an order as a purchase. Runs only inside the Durable Object.
import { validateSetting } from '@/features/settings/contract'
import { registry } from '@/features/settings/registry'
import { getSetting, putSetting } from '@/features/settings/server'
import { storefrontCacheOf } from './cache'
import type { FieldErrors } from './contract'
import { countsNow, itemId, TRACKING_KEYS, type TrackedPurchase, type Tracking, type TrackingMode } from './tracking'

const fields = Object.keys(TRACKING_KEYS) as (keyof Tracking)[]

export function trackingSettings(sql: SqlStorage): Tracking {
  return storefrontCacheOf(sql).tracking ??= Object.fromEntries(fields.map((field) => [field, getSetting(sql, TRACKING_KEYS[field])])) as Tracking
}

/** Null when no id is set: pages load nothing and ask nothing. */
export function storeTracking(sql: SqlStorage): Tracking | null {
  const tracking = trackingSettings(sql)
  return tracking.meta || tracking.tiktok || tracking.google ? tracking : null
}

export function saveTracking(storage: Pick<DurableObjectStorage, 'sql' | 'transactionSync'>, actorId: number, input: unknown): Tracking | FieldErrors {
  const values: Partial<Record<keyof Tracking, unknown>> = {}, errors: Record<string, string> = {}
  for (const field of fields) {
    const value = (input as Partial<Record<keyof Tracking, unknown>> | null)?.[field]
    const checked = validateSetting(registry.settings[TRACKING_KEYS[field]], typeof value === 'string' ? value.trim() : value)
    if (checked.ok) values[field] = checked.value
    else errors[field] = checked.error
  }
  if (Object.keys(errors).length) return { errors }
  storage.transactionSync(() => { for (const field of fields) putSetting(storage.sql, TRACKING_KEYS[field], values[field], actorId) })
  return values as Tracking
}

type Countable = { payment_status: string; total: number | null; created_at: number; tracked_at: number | null }
/** The store's mode while this order may be counted, for its invoice page; null otherwise. */
export const countMode = (sql: SqlStorage, order: Countable, now = Date.now()): TrackingMode | null => (countsNow(order, now) ? storeTracking(sql)?.mode ?? null : null)

/**
 * Counts an order as a purchase: once, whatever the browser or device. The answer goes to Meta, TikTok, and Google, so it
 * holds no number, secret, or buyer. Its id is random, and is kept nowhere.
 */
export function countPurchase(storage: Pick<DurableObjectStorage, 'sql' | 'transactionSync'>, number: string, secret: string, now = Date.now()): { purchase: TrackedPurchase | null } | { status: 404; error: string } {
  const { sql } = storage
  return storage.transactionSync(() => {
    const order = sql.exec<Countable & { id: number; secret: string }>('SELECT id, secret, payment_status, total, created_at, tracked_at FROM shopkit_orders WHERE number = ?', number).toArray()[0]
    if (!order || !secret || order.secret !== secret) return { status: 404, error: 'Pesanan tidak ditemukan.' }
    if (countMode(sql, order, now) === null) return { purchase: null }
    sql.exec('UPDATE shopkit_orders SET tracked_at = ? WHERE id = ?', now, order.id)
    // Gifts (priced 0) are not something bought.
    const items = sql.exec<{ product_code: string; combo: string; name: string; qty: number; price: number }>('SELECT product_code, combo, name, qty, price FROM shopkit_order_items WHERE order_id = ? AND price > 0 ORDER BY position', order.id).toArray()
    return { purchase: { id: crypto.randomUUID(), value: order.total!, items: items.map((i) => ({ id: itemId(i.product_code, JSON.parse(i.combo) as number[]), name: i.name, quantity: i.qty, price: i.price })) } }
  })
}
