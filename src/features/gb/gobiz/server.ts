import { enqueueCallback, invoiceEventPayload } from '@/features/gb/callbacks/server'
import { getSetting } from '@/features/settings/read'
import type { GobizConfig, GobizTransaction } from './client'
import type { GobizConnection, GobizOutlet, GobizSetup, GobizStatus } from './contract'
import { matchPayments } from './match'

// Runs inside the Db Durable Object. Network calls and sealing happen before these functions are called
// (routes for login, the alarm for polling), so every check and its write run without an await between.
// The bridge has one GoBiz login (gb_gobiz_sessions, id 1) and one receiving point (gb_connection, id 1).
// Token writes from the poller are compare-and-set on `updated_at`: if the owner logged in again while
// a poll was in flight, the poller's (older) tokens and verdicts are dropped.

type SessionRow = {
  email: string; access_token_sealed: string; refresh_token_sealed: string | null; outlets: string
  status: GobizStatus; last_error: string | null; last_polled_at: number | null; connected_at: number; updated_at: number
}

const toConnection = (row: SessionRow): GobizConnection => ({
  account: row.email, status: row.status, outlets: JSON.parse(row.outlets) as GobizOutlet[], last_error: row.last_error,
  last_polled_at: row.last_polled_at, connected_at: row.connected_at,
})

const session = (sql: SqlStorage) => sql.exec<SessionRow>('SELECT * FROM gb_gobiz_sessions WHERE id = 1').toArray()[0]

/** The login, the chosen outlet and the QRIS payload, as the dashboard shows them. */
export function getSetup(sql: SqlStorage): GobizSetup {
  const row = session(sql)
  const point = sql.exec<{ qris_payload: string | null; outlet_id: string | null; outlet_name: string | null }>('SELECT qris_payload, outlet_id, outlet_name FROM gb_connection WHERE id = 1').one()
  return { connection: row ? toConnection(row) : null, outlet_id: point.outlet_id, outlet_name: point.outlet_name, qris_payload: point.qris_payload }
}

/** Saves (or clears) the outlet's static QRIS payload. Tagged invoices already created keep theirs. */
export function saveQris(sql: SqlStorage, payload: string | null, now: number) {
  sql.exec('UPDATE gb_connection SET qris_payload = ?, updated_at = ? WHERE id = 1', payload, now)
}

/**
 * Stores a fresh login. A chosen outlet the account can no longer see (another account logged in) is cleared; with
 * no valid choice and exactly one outlet, that outlet is chosen, so the usual single-outlet account needs no extra step.
 */
export function saveSession(sql: SqlStorage, account: string, accessSealed: string, refreshSealed: string | null, outlets: GobizOutlet[], now: number) {
  sql.exec(`INSERT INTO gb_gobiz_sessions (id, email, access_token_sealed, refresh_token_sealed, outlets, status, connected_at, updated_at)
    VALUES (1, ?, ?, ?, ?, 'active', ?, ?)
    ON CONFLICT(id) DO UPDATE SET email = excluded.email, access_token_sealed = excluded.access_token_sealed,
      refresh_token_sealed = excluded.refresh_token_sealed, outlets = excluded.outlets, status = 'active', last_error = NULL,
      connected_at = excluded.connected_at, updated_at = excluded.updated_at`,
    account, accessSealed, refreshSealed, JSON.stringify(outlets), now, now)
  sql.exec('DELETE FROM gb_gobiz_otp WHERE id = 1')
  const current = sql.exec<{ outlet_id: string | null }>('SELECT outlet_id FROM gb_connection WHERE id = 1').one().outlet_id
  const chosen = outlets.find(outlet => outlet.id === current) ?? (outlets.length === 1 ? outlets[0] : undefined)
  if (chosen) sql.exec('UPDATE gb_connection SET outlet_id = ?, outlet_name = ?, updated_at = ? WHERE id = 1', chosen.id, chosen.name, now)
  else if (current) sql.exec('UPDATE gb_connection SET outlet_id = NULL, outlet_name = NULL, updated_at = ? WHERE id = 1', now)
  return getSetup(sql)
}

export const OTP_MAX_ATTEMPTS = 5

/** Remembers a sent code, replacing any earlier one. */
export function saveOtpChallenge(sql: SqlStorage, phone: string, tokenSealed: string, deviceId: string, expiresAt: number, now: number) {
  sql.exec(`INSERT INTO gb_gobiz_otp (id, phone, otp_token_sealed, device_id, expires_at, created_at) VALUES (1, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET phone = excluded.phone, otp_token_sealed = excluded.otp_token_sealed, device_id = excluded.device_id,
      attempts = 0, expires_at = excluded.expires_at, created_at = excluded.created_at`, phone, tokenSealed, deviceId, expiresAt, now)
}

export type OtpChallengeRow = { phone: string; otp_token_sealed: string; device_id: string }

/**
 * Hands out the pending code for one verification attempt, counting it first (synchronously), so a
 * guesser cannot run more than OTP_MAX_ATTEMPTS exchanges against GoBiz. The last allowed attempt deletes it.
 */
export function takeOtpChallenge(sql: SqlStorage, now: number): OtpChallengeRow | 'none' | 'expired' {
  const row = sql.exec<OtpChallengeRow & { attempts: number; expires_at: number }>('SELECT phone, otp_token_sealed, device_id, attempts, expires_at FROM gb_gobiz_otp WHERE id = 1').toArray()[0]
  if (!row) return 'none'
  if (row.expires_at <= now) { sql.exec('DELETE FROM gb_gobiz_otp WHERE id = 1'); return 'expired' }
  if (row.attempts + 1 >= OTP_MAX_ATTEMPTS) sql.exec('DELETE FROM gb_gobiz_otp WHERE id = 1')
  else sql.exec('UPDATE gb_gobiz_otp SET attempts = attempts + 1 WHERE id = 1')
  return { phone: row.phone, otp_token_sealed: row.otp_token_sealed, device_id: row.device_id }
}

/** Picks the outlet invoices are paid into. It must be one the connected account can see. */
export function chooseOutlet(sql: SqlStorage, outletId: string, now: number): 'ok' | 'not_connected' | 'unknown_outlet' {
  const row = session(sql)
  if (!row || row.status !== 'active') return 'not_connected'
  const outlet = (JSON.parse(row.outlets) as GobizOutlet[]).find(outlet => outlet.id === outletId)
  if (!outlet) return 'unknown_outlet'
  sql.exec('UPDATE gb_connection SET outlet_id = ?, outlet_name = ?, updated_at = ? WHERE id = 1', outlet.id, outlet.name, now)
  return 'ok'
}

/** Forgets the session and the outlet choice (the QRIS payload stays). Pending invoices simply expire. */
export function disconnect(sql: SqlStorage, now: number) {
  sql.exec('DELETE FROM gb_gobiz_sessions WHERE id = 1')
  sql.exec('DELETE FROM gb_gobiz_otp WHERE id = 1')
  sql.exec('UPDATE gb_connection SET outlet_id = NULL, outlet_name = NULL, updated_at = ? WHERE id = 1', now)
}

export type PollTarget = { outlet_id: string; access_token_sealed: string; refresh_token_sealed: string | null; updated_at: number; since: number }

/** The chosen outlet when it has pending invoices and the session can read it: at most one target. */
export function pollTargets(sql: SqlStorage): PollTarget[] {
  return sql.exec<PollTarget>(`SELECT c.outlet_id, s.access_token_sealed, s.refresh_token_sealed, s.updated_at,
      (SELECT min(created_at) FROM gb_invoices WHERE status = 'pending' AND outlet_id = c.outlet_id) AS since
    FROM gb_connection c JOIN gb_gobiz_sessions s ON s.id = 1
    WHERE c.outlet_id IS NOT NULL AND s.status = 'active' AND since IS NOT NULL`).toArray()
}

export const hasPollWork = (sql: SqlStorage) => pollTargets(sql).length !== 0

/** Stores a rotated token pair unless the session changed since `expected` (a new login wins). */
export function storeTokens(sql: SqlStorage, expected: number, accessSealed: string, refreshSealed: string | null, now: number) {
  return sql.exec('UPDATE gb_gobiz_sessions SET access_token_sealed = ?, refresh_token_sealed = ?, updated_at = ? WHERE id = 1 AND updated_at = ? RETURNING id',
    accessSealed, refreshSealed, now, expected).toArray().length !== 0
}

/** Marks the session dead (refresh failed), unless the owner logged in again meanwhile. */
export function expireSession(sql: SqlStorage, expected: number, message: string, now: number) {
  sql.exec("UPDATE gb_gobiz_sessions SET status = 'expired', last_error = ?, last_polled_at = ?, updated_at = ? WHERE id = 1 AND updated_at = ?",
    message, now, now, expected)
}

export function recordPoll(sql: SqlStorage, now: number, error: string | null) {
  sql.exec('UPDATE gb_gobiz_sessions SET last_polled_at = ?, last_error = ? WHERE id = 1', now, error)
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
