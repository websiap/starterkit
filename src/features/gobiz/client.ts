import type { GobizOutlet } from './contract'

// HTTP client for the GoBiz merchant portal, ported from the gobiz-bridge reference (src/index.js). The OTP
// login shapes come from AlfinAI/QrisMerchantID (MIT), which documents them from live portal HARs (Sep–Oct 2026).
// Unofficial: these are the calls the portal's web dashboard makes. Quirks that shape the design:
//  - The full "device" header set goes only to /goid/* (auth); data calls use a lean set.
//  - X-AppVersion is the portal's moving build id, so it comes from the GOBIZ_APP_VERSION var.
//  - Token responses carry no expires_in: a 401 on a data call is the only reliable "session dead" signal.
//  - Refresh tokens rotate: the new pair must always be stored.
//  - Transaction amounts (gross_amount) are in cents.

const GOBIZ_API = 'https://api.gobiz.co.id'
const GOJEK_API = 'https://api.gojekapi.com'
/**
 * Host for /goid/* (login, token). The reference proved api.gobiz.co.id from Cloudflare on 2026-10-29;
 * QrisMerchantID saw the browser portal use portal.gofoodmerchant.co.id from 2026-10-03. Override with the
 * GOBIZ_AUTH_BASE var if one stops working.
 */
export const DEFAULT_AUTH_BASE = GOBIZ_API
const PORTAL_ORIGIN = 'https://portal.gofoodmerchant.co.id'
const CLIENT_ID = 'go-biz-web-new'
export const DEFAULT_APP_VERSION = 'platform-v3.128.0-a941d748'
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149.0.0.0 Safari/537.36'
const TIMEOUT_MS = 15_000

export type Tokens = { access_token: string; refresh_token: string | null }

/** Portal settings that move without notice; read from Worker vars (see wrangler.jsonc). */
export type GobizConfig = { appVersion: string; authBase: string }
export const gobizConfig = (env: Pick<Cloudflare.Env, 'GOBIZ_APP_VERSION' | 'GOBIZ_AUTH_BASE'>): GobizConfig =>
  ({ appVersion: env.GOBIZ_APP_VERSION || DEFAULT_APP_VERSION, authBase: env.GOBIZ_AUTH_BASE || DEFAULT_AUTH_BASE })

/** A GoBiz call failed. `expired` means the session is dead and the merchant must log in again. */
export class GobizError extends Error {
  constructor(message: string, readonly expired = false) { super(message) }
}

/** `deviceId` is sent as x-uniqueid; one login (OTP request and its token exchange) keeps the same one. */
function authHeaders(appVersion: string, deviceId: string = crypto.randomUUID()) {
  return {
    'Accept': 'application/json, text/plain, */*',
    'Accept-Language': 'id',
    'Authentication-Type': 'go-id',
    'Authorization': 'Bearer',
    'Content-Type': 'application/json',
    'Gojek-Country-Code': 'ID',
    'Gojek-Timezone': 'Asia/Jakarta',
    'Origin': PORTAL_ORIGIN,
    'Referer': PORTAL_ORIGIN + '/',
    'User-Agent': USER_AGENT,
    'X-AppVersion': appVersion,
    'X-PhoneMake': 'Windows 10 64-bit',
    'X-PhoneModel': 'Chrome 149.0.0.0 on Windows 10 64-bit',
    'X-Platform': 'Web',
    'X-User-Locale': 'en-US',
    'X-User-Type': 'merchant',
    'sec-ch-ua': '"Google Chrome";v="149", "Chromium";v="149", "Not)A;Brand";v="24"',
    'sec-ch-ua-mobile': '?0',
    'sec-ch-ua-platform': '"Windows"',
    'x-DeviceOS': 'Web',
    'x-appId': 'go-biz-web-dashboard',
    'x-uniqueid': deviceId,
  }
}

const dataHeaders = (accessToken: string) => ({
  'Accept': 'application/json',
  'Authentication-Type': 'go-id',
  'Authorization': `Bearer ${accessToken}`,
  'Content-Type': 'application/json',
  'Origin': PORTAL_ORIGIN,
  'Referer': PORTAL_ORIGIN + '/',
  'User-Agent': USER_AGENT,
})

async function readJson(response: Response): Promise<Record<string, unknown>> {
  try { const data = await response.json(); return data && typeof data === 'object' ? data as Record<string, unknown> : {} } catch { return {} }
}

function gobizMessage(data: Record<string, unknown>) {
  const errors = data.errors
  const first = Array.isArray(errors) ? errors[0] as { message?: unknown } | undefined : undefined
  return typeof first?.message === 'string' ? first.message : null
}

async function call(url: string, init: RequestInit) {
  try { return await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) }) }
  catch { throw new GobizError('GoBiz tidak bisa dihubungi. Coba lagi sebentar lagi.') }
}

function tokensFrom(data: Record<string, unknown>): Tokens | null {
  return typeof data.access_token === 'string' && data.access_token
    ? { access_token: data.access_token, refresh_token: typeof data.refresh_token === 'string' ? data.refresh_token : null }
    : null
}

const fail = (data: Record<string, unknown>, status: number, what: string) =>
  new GobizError(`${what}${gobizMessage(data) ? `: ${gobizMessage(data)}` : ` (HTTP ${status})`}.`)

/** Portal password login: a priming request, then the token exchange that decides. */
export async function passwordLogin(email: string, password: string, config: GobizConfig): Promise<Tokens> {
  const headers = authHeaders(config.appVersion)
  try {
    await call(`${config.authBase}/goid/login/request`, { method: 'POST', headers, body: JSON.stringify({ email, login_type: 'password', client_id: CLIENT_ID }) })
  } catch { /* priming is not fatal; the token exchange below decides */ }
  const response = await call(`${config.authBase}/goid/token`, { method: 'POST', headers, body: JSON.stringify({ client_id: CLIENT_ID, grant_type: 'password', data: { email, password } }) })
  const data = await readJson(response)
  const tokens = response.ok ? tokensFrom(data) : null
  if (!tokens) throw fail(data, response.status, 'Login GoBiz gagal')
  return tokens
}

export type OtpChallenge = { otpToken: string; expiresInSeconds: number; length: number; resendAfterSeconds: number | null }

/**
 * Asks GoBiz to send a login code by SMS. `phone` is the bare national number (812…), as the portal sends it;
 * the portal sends no `login_type` here. The answer's `otp_token` is needed to exchange the code.
 */
export async function requestOtp(phone: string, config: GobizConfig, deviceId: string): Promise<OtpChallenge> {
  const response = await call(`${config.authBase}/goid/login/request`, { method: 'POST', headers: authHeaders(config.appVersion, deviceId), body: JSON.stringify({ client_id: CLIENT_ID, phone_number: phone, country_code: '62' }) })
  const body = await readJson(response)
  const data = (body.data && typeof body.data === 'object' ? body.data : {}) as Record<string, unknown>
  if (!response.ok || typeof data.otp_token !== 'string' || !data.otp_token) throw fail(body, response.status, 'GoBiz tidak mengirim OTP')
  const next = (data.next_state && typeof data.next_state === 'object' ? data.next_state : {}) as Record<string, unknown>
  return {
    otpToken: data.otp_token,
    expiresInSeconds: Number(data.otp_expires_in) > 0 ? Number(data.otp_expires_in) : 720,
    length: Number(data.otp_length) > 0 ? Number(data.otp_length) : 4,
    resendAfterSeconds: Number(next.timer_in_seconds) > 0 ? Number(next.timer_in_seconds) : null,
  }
}

/** Exchanges the SMS code for a session. Use the same `deviceId` as the request. */
export async function otpLogin(otp: string, otpToken: string, config: GobizConfig, deviceId: string): Promise<Tokens> {
  const response = await call(`${config.authBase}/goid/token`, { method: 'POST', headers: authHeaders(config.appVersion, deviceId), body: JSON.stringify({ client_id: CLIENT_ID, grant_type: 'otp', data: { otp, otp_token: otpToken } }) })
  const data = await readJson(response)
  const tokens = response.ok ? tokensFrom(data) : null
  if (!tokens) throw fail(data, response.status, 'Kode OTP ditolak')
  return tokens
}

/** Exchanges a refresh token for a new pair. Any failure means the session is dead. */
export async function refreshTokens(refreshToken: string, config: GobizConfig): Promise<Tokens> {
  const response = await call(`${config.authBase}/goid/token`, { method: 'POST', headers: authHeaders(config.appVersion), body: JSON.stringify({ client_id: CLIENT_ID, grant_type: 'refresh_token', data: { refresh_token: refreshToken } }) })
  const tokens = response.ok ? tokensFrom(await readJson(response)) : null
  if (!tokens) throw new GobizError('Sesi GoBiz berakhir. Login ulang dari tab Outlet.', true)
  return tokens
}

/**
 * Outlets the account can see. The reference only relied on `hits[].id` ("G" + digits); the name field
 * is read when present and falls back to the id.
 */
export async function listOutlets(accessToken: string): Promise<GobizOutlet[] | 'unauthorized'> {
  const response = await call(`${GOBIZ_API}/v1/merchants/search`, { method: 'POST', headers: dataHeaders(accessToken), body: JSON.stringify({ from: 0, size: 50 }) })
  if (response.status === 401) return 'unauthorized'
  if (!response.ok) throw new GobizError(`Daftar outlet GoBiz gagal dibaca (HTTP ${response.status}).`)
  const hits = (await readJson(response)).hits
  return (Array.isArray(hits) ? hits : []).flatMap((hit: { id?: unknown; name?: unknown }) =>
    hit && (typeof hit.id === 'string' || typeof hit.id === 'number')
      ? [{ id: String(hit.id), name: typeof hit.name === 'string' && hit.name.trim() ? hit.name.trim() : String(hit.id) }]
      : [])
}

export type GobizTransaction = { id: string; status: string; amount: number; time: number; settled: number | null }

const PAGE_SIZE = 50

/** One page of the outlet's transactions in [start, end], as the portal's Merchant Analytics asks for them. */
export async function transactionsPage(accessToken: string, outletId: string, start: number, end: number, from: number) {
  const query = `from=${from}&size=${PAGE_SIZE}&statuses=SETTLEMENT,CAPTURE,REFUND,PARTIAL_REFUND` +
    '&payment_types=QRIS,GOPAY,OFFLINE_CREDIT_CARD,OFFLINE_DEBIT_CARD,CREDIT_CARD' +
    `&start_time=${new Date(start).toISOString()}&end_time=${new Date(end).toISOString()}&merchant_ids=${encodeURIComponent(outletId)}`
  const response = await call(`${GOJEK_API}/merchant-analytics/v2/merchants/transactions?${query}`, { headers: dataHeaders(accessToken) })
  if (response.status === 401) return 'unauthorized' as const
  if (!response.ok) throw new GobizError(`Mutasi GoBiz gagal dibaca (HTTP ${response.status}).`)
  const data = await readJson(response)
  const raw = Array.isArray(data.transactions) ? data.transactions as Record<string, unknown>[] : []
  const transactions = raw.flatMap((tx): GobizTransaction[] => {
    const time = Date.parse(String(tx.transaction_time ?? ''))
    const cents = Number(tx.gross_amount)
    if (tx.id == null || Number.isNaN(time) || !Number.isFinite(cents)) return []
    const settled = Date.parse(String(tx.settlement_time ?? ''))
    return [{ id: String(tx.id), status: String(tx.transaction_status ?? ''), amount: Math.round(cents / 100), time, settled: Number.isNaN(settled) ? null : settled }]
  })
  return { transactions, received: raw.length, total: Number(data.total ?? raw.length) }
}

/** Pages through a window, at most `maxPages` requests (Workers limit subrequests per invocation). */
export async function fetchTransactions(accessToken: string, outletId: string, start: number, end: number, maxPages: number) {
  const all: GobizTransaction[] = []
  let from = 0
  for (let page = 0; page < maxPages; page++) {
    const result = await transactionsPage(accessToken, outletId, start, end, from)
    if (result === 'unauthorized') return result
    all.push(...result.transactions)
    from += result.received
    if (!result.received || from >= result.total) break
  }
  return all
}
