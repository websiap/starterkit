// Duitku's API (the same calls as usecase/infaqlink): QRIS inquiry, POP invoice, transaction status, the callback
// signature, and a credentials test that creates nothing. Credentials come from the organizer's settings.
import { getSetting } from '@/features/settings/read'
import { getSecret } from '@/features/settings/server'

export type DuitkuMode = 'production' | 'sandbox'
export type DuitkuConfig = { merchantCode: string; apiKey: string; mode: DuitkuMode; qrisMethod: string; baseUrl: string; popApiBaseUrl: string; popScriptUrl: string }
export type DuitkuError = { ok: false; error: string }

export const DUITKU_URLS: Record<DuitkuMode, Pick<DuitkuConfig, 'baseUrl' | 'popApiBaseUrl' | 'popScriptUrl'>> = {
  production: { baseUrl: 'https://passport.duitku.com', popApiBaseUrl: 'https://api-prod.duitku.com', popScriptUrl: 'https://app-prod.duitku.com/lib/js/duitku.js' },
  sandbox: { baseUrl: 'https://sandbox.duitku.com', popApiBaseUrl: 'https://api-sandbox.duitku.com', popScriptUrl: 'https://app-sandbox.duitku.com/lib/js/duitku.js' },
}

/** Whether Duitku is set up, without decrypting the key (the merchant code is set and a key row or env exists). */
export function duitkuReady(sql: SqlStorage, env: object): boolean {
  if (!getSetting(sql, 'event.duitkuMerchantCode')) return false
  if (typeof (env as Record<string, unknown>).DUITKU_API_KEY === 'string' && (env as Record<string, string>).DUITKU_API_KEY) return true
  return sql.exec(`SELECT 1 FROM settings WHERE key = 'event.duitkuApiKey'`).toArray().length > 0
}

/** The credentials, or null when Duitku is not set up. */
export async function duitkuConfig(storage: DurableObjectStorage, env: object): Promise<DuitkuConfig | null> {
  const merchantCode = getSetting(storage.sql, 'event.duitkuMerchantCode')
  const apiKey = merchantCode ? await getSecret(storage, env, 'event.duitkuApiKey') : null
  if (!merchantCode || !apiKey) return null
  const mode = getSetting(storage.sql, 'event.duitkuMode') === 'sandbox' ? 'sandbox' : 'production'
  return { merchantCode, apiKey, mode, qrisMethod: getSetting(storage.sql, 'event.duitkuQrisMethod') || 'SP', ...DUITKU_URLS[mode] }
}

const encoder = new TextEncoder()
const hex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('')
export const md5 = async (text: string) => hex(await crypto.subtle.digest('MD5', encoder.encode(text)))
export const sha256 = async (text: string) => hex(await crypto.subtle.digest('SHA-256', encoder.encode(text)))
function sameText(a: string, b: string) {
  let diff = a.length ^ b.length
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i % Math.max(b.length, 1))
  return diff === 0
}

/** Callback signature: MD5(merchantCode + amount + merchantOrderId + apiKey). */
export async function callbackSignatureValid(fields: Record<string, string>, config: DuitkuConfig) {
  const { merchantCode = '', amount = '', merchantOrderId = '', signature = '' } = fields
  if (merchantCode !== config.merchantCode || !/^[a-f0-9]{32}$/i.test(signature)) return false
  return sameText(await md5(merchantCode + amount + merchantOrderId + config.apiKey), signature.toLowerCase())
}

async function readJson(response: Response): Promise<Record<string, unknown> | null> {
  try { const value: unknown = JSON.parse(await response.text()); return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null } catch { return null }
}

type Charge = { merchantOrderId: string; amount: number; productDetails: string; email: string; phone: string; customerName: string; callbackUrl: string; returnUrl: string; expiryMinutes: number }

export async function createQris(c: DuitkuConfig, p: Charge): Promise<{ ok: true; reference: string; qrString: string } | DuitkuError> {
  try {
    const response = await fetch(`${c.baseUrl}/webapi/api/merchant/v2/inquiry`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        merchantCode: c.merchantCode, paymentAmount: p.amount, merchantOrderId: p.merchantOrderId, productDetails: p.productDetails, paymentMethod: c.qrisMethod,
        email: p.email, phoneNumber: p.phone, customerVaName: p.customerName, callbackUrl: p.callbackUrl, returnUrl: p.returnUrl, expiryPeriod: p.expiryMinutes,
        signature: await md5(c.merchantCode + p.merchantOrderId + p.amount + c.apiKey),
      }),
    })
    const r = await readJson(response)
    if (response.ok && r?.statusCode === '00' && typeof r.qrString === 'string' && r.qrString && typeof r.reference === 'string' && r.reference) return { ok: true, reference: r.reference, qrString: r.qrString }
    return { ok: false, error: String(r?.statusMessage ?? r?.Message ?? `Duitku menolak permintaan (${response.status}).`) }
  } catch { return { ok: false, error: 'Duitku tidak bisa dihubungi. Coba lagi sebentar.' } }
}

export async function createPop(c: DuitkuConfig, p: Charge, at = Date.now()): Promise<{ ok: true; reference: string } | DuitkuError> {
  try {
    const timestamp = String(at)
    const response = await fetch(`${c.popApiBaseUrl}/api/merchant/createInvoice`, {
      method: 'POST',
      headers: {
        Accept: 'application/json', 'Content-Type': 'application/json',
        'x-duitku-signature': await sha256(c.merchantCode + timestamp + c.apiKey), 'x-duitku-timestamp': timestamp, 'x-duitku-merchantcode': c.merchantCode,
      },
      body: JSON.stringify({
        paymentAmount: p.amount, merchantOrderId: p.merchantOrderId, productDetails: p.productDetails, email: p.email, phoneNumber: p.phone,
        customerVaName: p.customerName, callbackUrl: p.callbackUrl, returnUrl: p.returnUrl, expiryPeriod: p.expiryMinutes,
      }),
    })
    const r = await readJson(response)
    if (response.ok && r?.statusCode === '00' && typeof r.reference === 'string' && r.reference) return { ok: true, reference: r.reference }
    return { ok: false, error: String(r?.statusMessage ?? `Duitku menolak permintaan (${response.status}).`) }
  } catch { return { ok: false, error: 'Duitku tidak bisa dihubungi. Coba lagi sebentar.' } }
}

/** '00' paid, '01' pending, '02' failed or cancelled. */
export async function checkTransaction(c: DuitkuConfig, merchantOrderId: string): Promise<{ ok: true; statusCode: string; amount: string } | DuitkuError> {
  try {
    const response = await fetch(`${c.baseUrl}/webapi/api/merchant/transactionStatus`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ merchantCode: c.merchantCode, merchantOrderId, signature: await md5(c.merchantCode + merchantOrderId + c.apiKey) }),
    })
    const r = await readJson(response)
    if (response.ok && r && ['00', '01', '02'].includes(String(r.statusCode))) return { ok: true, statusCode: String(r.statusCode), amount: String(r.amount ?? '') }
    return { ok: false, error: `Status dari Duitku tidak terbaca (${response.status}).` }
  } catch { return { ok: false, error: 'Duitku tidak bisa dihubungi.' } }
}

/** Lists payment methods, which needs a valid signature but creates nothing. */
export async function testCredentials(c: DuitkuConfig, at = new Date()): Promise<{ ok: true } | DuitkuError> {
  const pad = (n: number) => String(n).padStart(2, '0')
  const datetime = `${at.getUTCFullYear()}-${pad(at.getUTCMonth() + 1)}-${pad(at.getUTCDate())} ${pad(at.getUTCHours())}:${pad(at.getUTCMinutes())}:${pad(at.getUTCSeconds())}`
  const amount = 10000
  try {
    const response = await fetch(`${c.baseUrl}/webapi/api/merchant/paymentmethod/getpaymentmethod`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ merchantcode: c.merchantCode, amount, datetime, signature: await sha256(c.merchantCode + amount + datetime + c.apiKey) }),
    })
    const r = await readJson(response)
    if (response.ok && r?.responseCode === '00') return { ok: true }
    return { ok: false, error: String(r?.responseMessage ?? r?.Message ?? `Ditolak Duitku (${response.status}).`) }
  } catch (e) { return { ok: false, error: `Duitku tidak bisa dihubungi: ${(e as Error).message}` } }
}
