import { claimDueCallbacks, enqueueCallback, nextCallbackAt, recordAttempt, type DueCallback } from '@/features/callbacks/server'
import { deliverCallback } from '@/features/callbacks/deliver'
import type { PingResult } from '@/features/callbacks/contract'
import { expireInvoices, nextExpiryAt } from '@/features/invoices/server'
import { DEFAULT_APP_VERSION, GobizError, fetchTransactions, refreshTokens } from '@/features/gobiz/client'
import * as gobiz from '@/features/gobiz/server'
import { seal, unseal } from './crypto'

// Background work of the bridge, driven by the Durable Object's single alarm. The alarm wakes only when
// something is due: a GoBiz poll (while invoices are pending on a connected outlet), the earliest pending
// invoice expiry, or a callback retry. Nothing pending, no alarm, no requests to GoBiz.

/** How often outlets with pending invoices are polled. The reference used 1 minute; kriskris updates every 5 s. */
export const POLL_INTERVAL_MS = 10_000
/** Workers on the Free plan allow 50 subrequests per invocation: 20 callbacks + 3 outlets × (4 pages + refresh + 4 pages). */
const SEND_BATCH = 20
const POLL_OUTLETS = 3
const POLL_PAGES = 4
/** Payments are looked up from a little before the oldest pending invoice. */
const POLL_LOOKBACK_MS = 5 * 60_000

type Storage = DurableObjectStorage

export async function runAlarm(storage: Storage, env: Cloudflare.Env) {
  const sql = storage.sql
  // Payments first, so an invoice paid in its last seconds is matched before it expires.
  await poll(storage, env)
  expireInvoices(sql, Date.now())
  const due = claimDueCallbacks(sql, Date.now(), SEND_BATCH)
  await Promise.all(due.map(row => send(storage, env, row)))
  await scheduleAlarm(storage, due.length === SEND_BATCH)
}

/**
 * Reads each due outlet's recent transactions and matches them. A 401 refreshes the session once (the new
 * token pair is stored, refresh tokens rotate); if that fails the session is marked expired and the merchant
 * must log in again. Other errors are recorded and retried on the next poll.
 */
async function poll(storage: Storage, env: Cloudflare.Env) {
  const sql = storage.sql
  const appVersion = env.GOBIZ_APP_VERSION || DEFAULT_APP_VERSION
  for (const target of gobiz.pollTargets(sql, POLL_OUTLETS)) {
    try {
      const read = (token: string) => fetchTransactions(token, target.outlet_id, target.since - POLL_LOOKBACK_MS, Date.now(), POLL_PAGES)
      let transactions = await read(await unseal(env.DATA_KEY, target.access_token_sealed))
      if (transactions === 'unauthorized') {
        if (!target.refresh_token_sealed) throw new GobizError('Sesi GoBiz berakhir. Login ulang dari tab Outlet.', true)
        const tokens = await refreshTokens(await unseal(env.DATA_KEY, target.refresh_token_sealed), appVersion)
        const access = await seal(env.DATA_KEY, tokens.access_token)
        const refresh = tokens.refresh_token ? await seal(env.DATA_KEY, tokens.refresh_token) : null
        if (!gobiz.storeTokens(sql, target.merchant_id, target.updated_at, access, refresh, Date.now())) continue // a new login replaced this session
        transactions = await read(tokens.access_token)
        if (transactions === 'unauthorized') throw new GobizError('Sesi GoBiz ditolak setelah diperbarui. Login ulang dari tab Outlet.', true)
      }
      gobiz.applyTransactions(sql, target.outlet_id, transactions, Date.now())
      gobiz.recordPoll(sql, target.merchant_id, Date.now(), null)
    } catch (error) {
      const message = error instanceof GobizError ? error.message : 'Gagal membaca mutasi GoBiz.'
      if (!(error instanceof GobizError)) console.error('gobiz poll', error)
      if (error instanceof GobizError && error.expired) gobiz.expireSession(sql, target.merchant_id, target.updated_at, message, Date.now())
      else gobiz.recordPoll(sql, target.merchant_id, Date.now(), message)
    }
  }
}

async function send(storage: Storage, env: Cloudflare.Env, row: DueCallback) {
  const status = await deliverCallback(env.DATA_KEY, row)
  recordAttempt(storage.sql, row.delivery_id, status, Date.now())
  return status
}

/** Points the alarm at the next due work (or now, when a callback batch was full), or clears it when idle. */
export async function scheduleAlarm(storage: Storage, more = false) {
  const times = [nextCallbackAt(storage.sql), nextExpiryAt(storage.sql), more ? Date.now() : null, gobiz.hasPollWork(storage.sql) ? Date.now() + POLL_INTERVAL_MS : null].filter((time): time is number => time !== null)
  if (!times.length) return storage.deleteAlarm()
  // Only ever move the alarm earlier. Pushing it later on every write would starve polling while invoices
  // keep arriving faster than the poll interval; an early alarm just runs and schedules the next one.
  // A time in the past is the alarm that is running now (or about to): replace it.
  const at = Math.max(Math.min(...times), Date.now())
  const current = await storage.getAlarm()
  if (current === null || current > at || current < Date.now()) await storage.setAlarm(at)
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
