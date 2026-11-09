import { enqueueCallback, invoiceEventPayload } from '@/features/callbacks/server'
import { getSetting } from '@/features/settings/read'
import type { GobizConfig, GobizTransaction } from './client'
import type { GobizConnection, GobizOutlet, GobizStatus } from './contract'
import { matchPayments } from './match'

// Runs inside the Db Durable Object. Network calls and sealing happen before these functions are called
// (routes for login, the alarm for polling), so every check and its write run without an await between.
// Token writes from the poller are compare-and-set on `updated_at`: if the merchant logged in again while
// a poll was in flight, the poller's (older) tokens and verdicts are dropped.

type SessionRow = {
  merchant_id: string; email: string; access_token_sealed: string; refresh_token_sealed: string | null; outlets: string
  status: GobizStatus; last_error: string | null; last_polled_at: number | null; connected_at: number; updated_at: number
}

const owns = (sql: SqlStorage, userId: number, merchantId: string) =>
  sql.exec('SELECT 1 FROM gb_merchants WHERE id = ? AND user_id = ?', merchantId, userId).toArray().length !== 0

const toConnection = (row: SessionRow): GobizConnection => ({
  account: row.email, status: row.status, outlets: JSON.parse(row.outlets) as GobizOutlet[], last_error: row.last_error,
  last_polled_at: row.last_polled_at, connected_at: row.connected_at,
})

/** The merchant's connection, `null` when not connected, `undefined` when the merchant is not the user's. */
export function getConnection(sql: SqlStorage, userId: number, merchantId: string): GobizConnection | null | undefined {
  if (!owns(sql, userId, merchantId)) return undefined
  const row = sql.exec<SessionRow>('SELECT * FROM gb_gobiz_sessions WHERE merchant_id = ?', merchantId).toArray()[0]
  return row ? toConnection(row) : null
}

/**
 * Stores a fresh login. If the merchant's chosen outlet is not among the outlets this account can see
 * (another account logged in), the outlet choice is cleared.
 */
export function saveSession(sql: SqlStorage, userId: number, merchantId: string, account: string, accessSealed: string, refreshSealed: string | null, outlets: GobizOutlet[], now: number) {
  if (!owns(sql, userId, merchantId)) return undefined
  sql.exec(`INSERT INTO gb_gobiz_sessions (merchant_id, email, access_token_sealed, refresh_token_sealed, outlets, status, connected_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 'active', ?, ?)
    ON CONFLICT(merchant_id) DO UPDATE SET email = excluded.email, access_token_sealed = excluded.access_token_sealed,
      refresh_token_sealed = excluded.refresh_token_sealed, outlets = excluded.outlets, status = 'active', last_error = NULL,
      connected_at = excluded.connected_at, updated_at = excluded.updated_at`,
    merchantId, account, accessSealed, refreshSealed, JSON.stringify(outlets), now, now)
  sql.exec('DELETE FROM gb_gobiz_otp WHERE merchant_id = ?', merchantId)
  const current = sql.exec<{ outlet_id: string | null }>('SELECT outlet_id FROM gb_merchants WHERE id = ?', merchantId).one().outlet_id
  if (current && !outlets.some(outlet => outlet.id === current)) sql.exec('UPDATE gb_merchants SET outlet_id = NULL, outlet_name = NULL, updated_at = ? WHERE id = ?', now, merchantId)
  else if (current) sql.exec('UPDATE gb_merchants SET outlet_name = ? WHERE id = ?', outlets.find(outlet => outlet.id === current)!.name, merchantId)
  return getConnection(sql, userId, merchantId)!
}

export const OTP_MAX_ATTEMPTS = 5

/** Remembers a sent code for the merchant, replacing any earlier one. */
export function saveOtpChallenge(sql: SqlStorage, userId: number, merchantId: string, phone: string, tokenSealed: string, deviceId: string, expiresAt: number, now: number) {
  if (!owns(sql, userId, merchantId)) return false
  sql.exec(`INSERT INTO gb_gobiz_otp (merchant_id, phone, otp_token_sealed, device_id, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(merchant_id) DO UPDATE SET phone = excluded.phone, otp_token_sealed = excluded.otp_token_sealed, device_id = excluded.device_id,
      attempts = 0, expires_at = excluded.expires_at, created_at = excluded.created_at`, merchantId, phone, tokenSealed, deviceId, expiresAt, now)
  return true
}

export type OtpChallengeRow = { phone: string; otp_token_sealed: string; device_id: string }

/**
 * Hands out the pending code for one verification attempt, counting it first (synchronously), so a
 * guesser cannot run more than OTP_MAX_ATTEMPTS exchanges against GoBiz. The last allowed attempt deletes it.
 */
export function takeOtpChallenge(sql: SqlStorage, userId: number, merchantId: string, now: number): OtpChallengeRow | 'missing' | 'none' | 'expired' {
  if (!owns(sql, userId, merchantId)) return 'missing'
  const row = sql.exec<OtpChallengeRow & { attempts: number; expires_at: number }>('SELECT phone, otp_token_sealed, device_id, attempts, expires_at FROM gb_gobiz_otp WHERE merchant_id = ?', merchantId).toArray()[0]
  if (!row) return 'none'
  if (row.expires_at <= now) { sql.exec('DELETE FROM gb_gobiz_otp WHERE merchant_id = ?', merchantId); return 'expired' }
  if (row.attempts + 1 >= OTP_MAX_ATTEMPTS) sql.exec('DELETE FROM gb_gobiz_otp WHERE merchant_id = ?', merchantId)
  else sql.exec('UPDATE gb_gobiz_otp SET attempts = attempts + 1 WHERE merchant_id = ?', merchantId)
  return { phone: row.phone, otp_token_sealed: row.otp_token_sealed, device_id: row.device_id }
}

/** Picks the outlet the merchant's invoices are paid into. It must be one the connected account can see. */
export function chooseOutlet(sql: SqlStorage, userId: number, merchantId: string, outletId: string, now: number): 'ok' | 'missing' | 'not_connected' | 'unknown_outlet' {
  if (!owns(sql, userId, merchantId)) return 'missing'
  const row = sql.exec<SessionRow>('SELECT * FROM gb_gobiz_sessions WHERE merchant_id = ?', merchantId).toArray()[0]
  if (!row || row.status !== 'active') return 'not_connected'
  const outlet = (JSON.parse(row.outlets) as GobizOutlet[]).find(outlet => outlet.id === outletId)
  if (!outlet) return 'unknown_outlet'
  sql.exec('UPDATE gb_merchants SET outlet_id = ?, outlet_name = ?, updated_at = ? WHERE id = ?', outlet.id, outlet.name, now, merchantId)
  return 'ok'
}

/** Forgets the session and the outlet choice. Pending invoices simply expire. */
export function disconnect(sql: SqlStorage, userId: number, merchantId: string, now: number) {
  if (!owns(sql, userId, merchantId)) return false
  sql.exec('DELETE FROM gb_gobiz_sessions WHERE merchant_id = ?', merchantId)
  sql.exec('DELETE FROM gb_gobiz_otp WHERE merchant_id = ?', merchantId)
  sql.exec('UPDATE gb_merchants SET outlet_id = NULL, outlet_name = NULL, updated_at = ? WHERE id = ?', now, merchantId)
  return true
}

export type PollTarget = { outlet_id: string; merchant_id: string; access_token_sealed: string; refresh_token_sealed: string | null; updated_at: number; since: number }

/**
 * Outlets with pending invoices and an active session to read them with, least recently polled first.
 * An outlet shared by several merchants is polled once, with any one of their sessions.
 */
export function pollTargets(sql: SqlStorage, limit: number): PollTarget[] {
  return sql.exec<PollTarget>(`SELECT pending.outlet_id, pending.since, s.merchant_id, s.access_token_sealed, s.refresh_token_sealed, s.updated_at
    FROM (SELECT outlet_id, min(created_at) AS since FROM gb_invoices WHERE status = 'pending' GROUP BY outlet_id) AS pending
    JOIN gb_gobiz_sessions s ON s.merchant_id = (
      SELECT s2.merchant_id FROM gb_gobiz_sessions s2 JOIN gb_merchants m ON m.id = s2.merchant_id
      WHERE m.outlet_id = pending.outlet_id AND s2.status = 'active' ORDER BY coalesce(s2.last_polled_at, 0) LIMIT 1)
    ORDER BY coalesce(s.last_polled_at, 0) LIMIT ?`, limit).toArray()
}

export const hasPollWork = (sql: SqlStorage) => sql.exec(`SELECT 1 FROM gb_invoices i JOIN gb_merchants m ON m.outlet_id = i.outlet_id
  JOIN gb_gobiz_sessions s ON s.merchant_id = m.id WHERE i.status = 'pending' AND s.status = 'active' LIMIT 1`).toArray().length !== 0

/** Stores a rotated token pair unless the session changed since `expected` (a new login wins). */
export function storeTokens(sql: SqlStorage, merchantId: string, expected: number, accessSealed: string, refreshSealed: string | null, now: number) {
  return sql.exec('UPDATE gb_gobiz_sessions SET access_token_sealed = ?, refresh_token_sealed = ?, updated_at = ? WHERE merchant_id = ? AND updated_at = ? RETURNING merchant_id',
    accessSealed, refreshSealed, now, merchantId, expected).toArray().length !== 0
}

/** Marks the session dead (refresh failed), unless the merchant logged in again meanwhile. */
export function expireSession(sql: SqlStorage, merchantId: string, expected: number, message: string, now: number) {
  sql.exec("UPDATE gb_gobiz_sessions SET status = 'expired', last_error = ?, last_polled_at = ?, updated_at = ? WHERE merchant_id = ? AND updated_at = ?",
    message, now, now, merchantId, expected)
}

export function recordPoll(sql: SqlStorage, merchantId: string, now: number, error: string | null) {
  sql.exec('UPDATE gb_gobiz_sessions SET last_polled_at = ?, last_error = ? WHERE merchant_id = ?', now, error, merchantId)
}

type PendingInvoice = { id: string; merchant_id: string; total: number; base_amount: number; unique_code: number; label: string; created_at: number; created_via: 'api' | 'dashboard' }

/** Marks invoices of the outlet paid for matching transactions and queues invoice.paid for each API invoice. */
export function applyTransactions(sql: SqlStorage, outletId: string, transactions: GobizTransaction[], now: number) {
  if (!transactions.length) return 0
  const pending = sql.exec<PendingInvoice>("SELECT id, merchant_id, total, base_amount, unique_code, label, created_at, created_via FROM gb_invoices WHERE status = 'pending' AND outlet_id = ?", outletId).toArray()
  if (!pending.length) return 0
  const used = new Set(sql.exec<{ id: string }>('SELECT matched_tx_id AS id FROM gb_invoices WHERE matched_tx_id IN (SELECT value FROM json_each(?))',
    JSON.stringify(transactions.map(tx => tx.id))).toArray().map(row => row.id))
  const byId = new Map(pending.map(invoice => [invoice.id, invoice]))
  let paid = 0
  for (const { invoiceId, tx } of matchPayments(pending, transactions, used)) {
    const paidAt = tx.settled ?? tx.time
    const updated = sql.exec("UPDATE gb_invoices SET status = 'paid', paid_at = ?, matched_tx_id = ? WHERE id = ? AND status = 'pending' RETURNING id", paidAt, tx.id, invoiceId).toArray().length
    if (!updated) continue
    const invoice = byId.get(invoiceId)!
    if (invoice.created_via === 'api') enqueueCallback(sql, invoice.merchant_id, invoice.id, 'invoice.paid', invoiceEventPayload('invoice.paid', { ...invoice, paid_at: paidAt }), now, crypto.randomUUID())
    paid++
  }
  return paid
}

/** The portal values from the settings (see settings.ts). Reads SQLite directly: no cache, and the defaults when nothing is saved. */
export function gobizConfig(sql: SqlStorage): GobizConfig {
  return { appVersion: getSetting(sql, 'gobiz.appVersion'), authBase: getSetting(sql, 'gobiz.authBase').replace(/\/+$/, '') }
}
