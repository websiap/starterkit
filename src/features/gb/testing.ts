import { runInDurableObject } from 'cloudflare:test'
import { env, exports } from 'cloudflare:workers'
import { crc16 } from '@/features/gb/qris/emv'
import { seal } from '@/features/gb/crypto'
import type { ApiCredentials, Merchant } from '@/features/gb/merchants/contract'
import { ORIGIN, PASSWORD, call, cookieOf } from '../../../tests/helpers'

export const tlv = (tag: string, value: string) => tag + String(value.length).padStart(2, '0') + value
const withCrc = (body: string) => body + crc16(body).toString(16).toUpperCase().padStart(4, '0')

/** A static QRIS payload like the one printed on an outlet's sticker (no amount, initiation "11"). */
export const STATIC_QRIS = withCrc(
  tlv('00', '01') + tlv('01', '11') +
  tlv('26', tlv('00', 'ID.CO.QRIS.WWW') + tlv('01', '936009153456789012') + tlv('02', 'UMI') + tlv('03', 'ID1020001234567')) +
  tlv('52', '5411') + tlv('53', '360') + tlv('55', '01') + tlv('58', 'ID') + tlv('59', 'WARUNG BAROKAH') + tlv('60', 'JAKARTA') +
  tlv('61', '10110') + '6304',
)

export const inMain = <R>(callback: (sql: SqlStorage) => R) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => callback(state.storage.sql))

/**
 * Simulates a finished GoBiz login, outlet choice and QRIS payload for the bridge. Tokens are sealed with the test
 * DATA_KEY, so the poller can read them; `access` is what the fake GoBiz expects as the Bearer token. Replaces any
 * earlier connection (the bridge has only one).
 */
export async function connectOutlet(outlet: string, { access = 'access-1', refresh = 'refresh-1' as string | null, qris = true } = {}) {
  const sealedAccess = await seal(env.DATA_KEY, access)
  const sealedRefresh = refresh ? await seal(env.DATA_KEY, refresh) : null
  await inMain(sql => {
    sql.exec('DELETE FROM gb_gobiz_sessions')
    sql.exec(`INSERT INTO gb_gobiz_sessions (id, email, access_token_sealed, refresh_token_sealed, outlets, status, connected_at, updated_at)
      VALUES (1, 'owner@shop.example', ?, ?, ?, 'active', 1, 1)`, sealedAccess, sealedRefresh, JSON.stringify([{ id: outlet, name: 'Warung Barokah' }]))
    sql.exec('UPDATE gb_connection SET outlet_id = ?, outlet_name = ?, qris_payload = ?, updated_at = 1 WHERE id = 1', outlet, 'Warung Barokah', qris ? STATIC_QRIS : null)
  })
}

/** Creates a merchant with API credentials. `outlet` simulates the bridge's connected GoBiz outlet (null leaves the connection alone). */
export async function setupMerchant(cookie: string, { name = 'Toko Uji', outlet = 'G123456789' as string | null } = {}) {
  const merchant = await (await call('/api/admin/merchants', { method: 'POST', cookie, body: { name, callback_url: 'https://shop.example/webhook' } })).json<Merchant>()
  const credentials = await (await call(`/api/admin/merchants/${merchant.id}/api-key`, { method: 'POST', cookie })).json<ApiCredentials>()
  if (outlet) await connectOutlet(outlet)
  return { merchant, credentials }
}

const hex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join('')
const encoder = new TextEncoder()

/** Signs like a kriskris client: v1=HMAC-SHA256(secret, timestamp\nMETHOD\npath\nquery\nhex(sha256(body))). */
export async function sign(secret: string, method: string, pathAndQuery: string, body: string, timestamp = new Date().toISOString()) {
  const url = new URL(ORIGIN + pathAndQuery)
  const canonical = [timestamp, method, url.pathname, url.search.slice(1), hex(await crypto.subtle.digest('SHA-256', encoder.encode(body)))].join('\n')
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return { timestamp, signature: 'v1=' + hex(await crypto.subtle.sign('HMAC', key, encoder.encode(canonical))) }
}

type ExternalOptions = { body?: unknown; timestamp?: string; headers?: Record<string, string> }

/** Calls the external API the way a merchant's server does: no Origin, no cookie, signed headers. */
export async function external(credentials: ApiCredentials, method: string, pathAndQuery: string, { body, timestamp, headers = {} }: ExternalOptions = {}) {
  const raw = body === undefined ? '' : JSON.stringify(body)
  const signed = await sign(credentials.api_secret, method, pathAndQuery, raw, timestamp)
  return exports.default.fetch(new Request(ORIGIN + pathAndQuery, {
    method,
    headers: {
      'X-API-Key': credentials.api_key,
      'X-Kriskris-Timestamp': signed.timestamp,
      'X-Kriskris-Signature': signed.signature,
      ...(raw ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    body: raw || undefined,
  }))
}

/** Creates a `member` account (the admin sets a temporary password, the member changes it) and returns its session cookie. */
export async function memberSession(admin: string, username = 'member') {
  await call('/api/admin/users', { method: 'POST', cookie: admin, body: { username, password: PASSWORD, role: 'member' } })
  const first = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username, password: PASSWORD } }))
  await call('/api/auth/password', { method: 'POST', cookie: first, body: { currentPassword: PASSWORD, newPassword: 'Permanent-member-123!' } })
  return cookieOf(await call('/api/auth/login', { method: 'POST', body: { username, password: 'Permanent-member-123!' } }))
}
