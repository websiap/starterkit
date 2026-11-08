import { claimDueCallbacks, enqueueCallback, nextCallbackAt, recordAttempt, type DueCallback } from '@/features/callbacks/server'
import { deliverCallback } from '@/features/callbacks/deliver'
import type { PingResult } from '@/features/callbacks/contract'
import { expireInvoices, nextExpiryAt } from '@/features/invoices/server'

// Background work of the bridge, driven by the Durable Object's single alarm. The alarm wakes only when
// something is due: the earliest pending invoice expiry or callback retry. Nothing pending, no alarm.

/** Sends per alarm run. Workers on the Free plan allow 50 subrequests per invocation; polling needs some. */
const SEND_BATCH = 20

type Storage = DurableObjectStorage

export async function runAlarm(storage: Storage, env: Cloudflare.Env) {
  const sql = storage.sql
  // Step 3: poll GoBiz for outlets with pending invoices and match payments here, before expiry.
  expireInvoices(sql, Date.now())
  const due = claimDueCallbacks(sql, Date.now(), SEND_BATCH)
  await Promise.all(due.map(row => send(storage, env, row)))
  await scheduleAlarm(storage, due.length === SEND_BATCH)
}

async function send(storage: Storage, env: Cloudflare.Env, row: DueCallback) {
  const status = await deliverCallback(env.DATA_KEY, row)
  recordAttempt(storage.sql, row.delivery_id, status, Date.now())
  return status
}

/** Points the alarm at the next due work (or now, when a batch was full), or clears it when idle. */
export async function scheduleAlarm(storage: Storage, more = false) {
  const times = [nextCallbackAt(storage.sql), nextExpiryAt(storage.sql), more ? Date.now() : null].filter((time): time is number => time !== null)
  if (times.length) await storage.setAlarm(Math.max(Math.min(...times), Date.now()))
  else await storage.deleteAlarm()
}

/** Runs after a write that may add due work, then returns the write's result. */
export async function thenSchedule<T>(storage: Storage, result: T) {
  await scheduleAlarm(storage)
  return result
}

/** Queues a test.ping and sends it now, so the dashboard can show the result. A failure retries like any callback. */
export async function sendTestPing(storage: Storage, env: Cloudflare.Env, userId: number, merchantId: string): Promise<PingResult | null> {
  const owned = storage.sql.exec('SELECT 1 FROM gb_merchants WHERE id = ? AND user_id = ?', merchantId, userId).toArray().length
  if (!owned) return null
  const now = Date.now()
  const row = enqueueCallback(storage.sql, merchantId, null, 'test.ping', { merchant_id: merchantId, ts: new Date(now).toISOString() }, now, crypto.randomUUID(), true)!
  const status = await send(storage, env, row)
  await scheduleAlarm(storage)
  return { delivery_id: row.delivery_id, delivered: status >= 200 && status < 300, status }
}
