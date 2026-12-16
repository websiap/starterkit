// Copied from shopkit's duitku.ts (settings renamed to kios.*).
// Duitku POP's API (Durable Object only): open a payment page, ask for a transaction's status, test the credentials, and
// check the callback's signature. Field names, URLs, and HMAC-SHA256 signatures follow Duitku's own WooCommerce plugin
// (github.com/duitkupg/duitku-pop-woocommerce, 2026-04); its PHP library still signs with MD5/SHA-256 of the fields and
// the key, so a callback signed either way is accepted. Every answer about money is asked from Duitku (`checkTransaction`).
import { getSecret, getSetting } from '@/features/settings/server'

export type DuitkuMode = 'sandbox' | 'production'
export type DuitkuConfig = { merchantCode: string; apiKey: string; mode: DuitkuMode }
export type DuitkuError = { ok: false; error: string }

/** Duitku's limits: a payment page lives 1 to 1440 minutes; the least amount is Rp10.000 (`ONLINE_MIN` in order.ts). */
export const DUITKU_MAX_MINUTES = 1440

const POP = { sandbox: 'https://api-sandbox.duitku.com', production: 'https://api-prod.duitku.com' } as const
const PASSPORT = { sandbox: 'https://sandbox.duitku.com', production: 'https://passport.duitku.com' } as const

/** The mode when the merchant code and key are both stored, without decrypting the key; null when not set up. */
export function duitkuMode(sql: SqlStorage): DuitkuMode | null {
  if (!getSetting(sql, 'kios.duitkuMerchantCode') || !sql.exec(`SELECT 1 FROM settings WHERE key = 'kios.duitkuApiKey'`).toArray().length) return null
  return getSetting(sql, 'kios.duitkuMode') as DuitkuMode
}
/** Whether buyers may choose Pembayaran Online. */
export const onlineReady = (sql: SqlStorage) => getSetting(sql, 'kios.online') && duitkuMode(sql) !== null

export async function duitkuConfig(storage: DurableObjectStorage, env: object): Promise<DuitkuConfig | null> {
  const mode = duitkuMode(storage.sql)
  if (!mode) return null
  const apiKey = await getSecret(storage, env, 'kios.duitkuApiKey').catch((error: unknown) => { console.error('Duitku API key unreadable', error instanceof Error ? error.message : ''); return null })
  return apiKey ? { merchantCode: getSetting(storage.sql, 'kios.duitkuMerchantCode'), apiKey, mode } : null
}

const encoder = new TextEncoder()
const hex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('')
async function hmac(text: string, key: string) {
  const imported = await crypto.subtle.importKey('raw', encoder.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return hex(await crypto.subtle.sign('HMAC', imported, encoder.encode(text)))
}
const digest = async (algorithm: 'MD5' | 'SHA-256', text: string) => hex(await crypto.subtle.digest(algorithm, encoder.encode(text)))
function sameText(a: string, b: string) {
  let diff = a.length ^ b.length
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i % Math.max(b.length, 1))
  return diff === 0
}

/** The callback's signature over merchantCode + amount + merchantOrderId: HMAC-SHA256, or the older MD5. */
export async function callbackSignatureValid(fields: Record<string, string>, c: DuitkuConfig): Promise<boolean> {
  const { merchantCode = '', amount = '', merchantOrderId = '' } = fields
  const signature = (fields.signature ?? '').toLowerCase()
  if (merchantCode !== c.merchantCode) return false
  const text = merchantCode + amount + merchantOrderId
  if (/^[a-f0-9]{64}$/.test(signature)) return sameText(await hmac(text, c.apiKey), signature)
  return /^[a-f0-9]{32}$/.test(signature) && sameText(await digest('MD5', text + c.apiKey), signature)
}

/** Posts JSON. The answer is an object, or the text Duitku sends for some refusals ("Minimum Payment 10000"). */
async function post(url: string, body: unknown, headers: Record<string, string> = {}): Promise<{ ok: true; data: Record<string, unknown> } | DuitkuError> {
  try {
    const response = await fetch(url, { method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(20_000) })
    const text = await response.text()
    let data: unknown = null
    try { data = JSON.parse(text) } catch { /* plain text */ }
    const record = data && typeof data === 'object' && !Array.isArray(data) ? data as Record<string, unknown> : null
    if (response.ok && record) return { ok: true, data: record }
    return { ok: false, error: `Duitku menolak permintaan (${response.status}): ${String(record?.statusMessage ?? record?.Message ?? text).replace(/\s+/g, ' ').slice(0, 200)}` }
  } catch { return { ok: false, error: 'Duitku tidak bisa dihubungi.' } }
}

export type Invoice = { merchantOrderId: string; amount: number; productDetails: string; email: string; phone: string; name: string; callbackUrl: string; returnUrl: string; minutes: number }

/** Opens a payment page where the buyer picks QRIS, a virtual account, an e-wallet, and so on. */
export async function createInvoice(c: DuitkuConfig, p: Invoice, now = Date.now()): Promise<{ ok: true; reference: string; url: string } | DuitkuError> {
  const answer = await post(`${POP[c.mode]}/api/merchant/createInvoice`, {
    merchantOrderId: p.merchantOrderId, paymentAmount: p.amount, productDetails: p.productDetails.slice(0, 255), email: p.email, phoneNumber: p.phone,
    customerVaName: p.name.slice(0, 20), callbackUrl: p.callbackUrl, returnUrl: p.returnUrl, expiryPeriod: p.minutes,
  }, { 'x-duitku-signature': await hmac(c.merchantCode + now, c.apiKey), 'x-duitku-timestamp': String(now), 'x-duitku-merchantcode': c.merchantCode })
  if (!answer.ok) return answer
  const { statusCode, statusMessage, reference, paymentUrl } = answer.data
  if (statusCode !== '00' || typeof reference !== 'string' || !reference || !duitkuUrl(paymentUrl)) return { ok: false, error: `Duitku: ${String(statusMessage ?? 'jawaban tidak dikenal').slice(0, 200)}` }
  return { ok: true, reference, url: paymentUrl }
}
/** The buyer is only ever sent to Duitku itself. */
function duitkuUrl(value: unknown): value is string {
  if (typeof value !== 'string' || !URL.canParse(value)) return false
  const url = new URL(value)
  return url.protocol === 'https:' && (url.hostname === 'duitku.com' || url.hostname.endsWith('.duitku.com'))
}

export type TransactionState = { ok: true; state: 'paid' | 'pending' | 'failed'; amount: number; reference: string }
export async function checkTransaction(c: DuitkuConfig, merchantOrderId: string): Promise<TransactionState | DuitkuError> {
  const answer = await post(`${POP[c.mode]}/api/merchant/transactionStatus`, { merchantCode: c.merchantCode, merchantOrderId, signature: await hmac(c.merchantCode + merchantOrderId, c.apiKey) })
  if (!answer.ok) return answer
  const { statusCode, amount, reference } = answer.data
  const state = statusCode === '00' ? 'paid' : statusCode === '01' ? 'pending' : statusCode === '02' ? 'failed' : null
  // A paid answer without a readable amount proves nothing.
  return state && (state !== 'paid' || (amount !== undefined && amount !== null && Number.isInteger(Number(amount)))) ? { ok: true, state, amount: Number(amount), reference: typeof reference === 'string' ? reference : '' } : { ok: false, error: 'Status dari Duitku tidak terbaca.' }
}

/** Lists the project's payment methods: needs a right code and key, and creates nothing. */
export async function testCredentials(c: DuitkuConfig, at = new Date()): Promise<{ ok: true; methods: string[] } | DuitkuError> {
  const datetime = at.toISOString().slice(0, 19).replace('T', ' '), amount = 10_000
  const answer = await post(`${PASSPORT[c.mode]}/webapi/api/merchant/paymentmethod/getpaymentmethod`,
    { merchantcode: c.merchantCode, amount, datetime, signature: await digest('SHA-256', c.merchantCode + amount + datetime + c.apiKey) })
  if (!answer.ok) return answer
  const { responseCode, responseMessage, paymentFee } = answer.data
  if (responseCode !== '00') return { ok: false, error: `Duitku: ${String(responseMessage ?? 'kode atau API key salah').slice(0, 200)}` }
  return { ok: true, methods: Array.isArray(paymentFee) ? paymentFee.flatMap((m: { paymentName?: unknown }) => (typeof m?.paymentName === 'string' ? [m.paymentName] : [])) : [] }
}
