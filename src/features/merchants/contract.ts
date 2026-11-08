// Shared by client and server: no React, Hono, or database imports.
import { inspectStaticQris } from '@/features/qris/emv'

/** What the dashboard sees. Secrets are never returned after they are first shown. */
export type Merchant = {
  id: string
  name: string
  active: boolean
  api_key_prefix: string | null
  has_callback_secret: boolean
  callback_url: string | null
  qris_payload: string | null
  outlet_id: string | null
  outlet_name: string | null
  /** GoBiz session state; null when never connected. */
  gobiz_status: 'active' | 'expired' | null
  created_at: number
  updated_at: number
}

export type MerchantInput = {
  name: string
  active: boolean
  callback_url: string | null
  qris_payload: string | null
}

/** Shown once, right after they are generated. */
export type ApiCredentials = { api_key: string; api_secret: string }
export type CallbackSecret = { callback_secret: string }

export const MERCHANT_ID = /^m-[a-z0-9]{8}$/
export const MERCHANT_LIMITS = { name: 80, callbackUrl: 500 } as const

/** Validates untrusted input for create and update. Returns an Indonesian error message when invalid. */
export function parseMerchant(value: unknown): MerchantInput | { error: string } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'Data merchant tidak valid.' }
  const body = value as Record<string, unknown>
  const name = typeof body.name === 'string' ? body.name.trim() : ''
  if (!name || name.length > MERCHANT_LIMITS.name) return { error: `Isi nama merchant (maks. ${MERCHANT_LIMITS.name} karakter).` }
  const active = body.active === undefined ? true : body.active
  if (typeof active !== 'boolean') return { error: 'Status aktif tidak valid.' }

  const rawUrl = typeof body.callback_url === 'string' ? body.callback_url.trim() : body.callback_url ?? null
  let callback_url: string | null = null
  if (rawUrl !== null && rawUrl !== '') {
    if (typeof rawUrl !== 'string' || rawUrl.length > MERCHANT_LIMITS.callbackUrl || !isHttpUrl(rawUrl)) return { error: 'Callback URL harus alamat http(s) yang lengkap (maks. 500 karakter).' }
    callback_url = rawUrl
  }

  const rawPayload = typeof body.qris_payload === 'string' ? body.qris_payload.trim() : body.qris_payload ?? null
  let qris_payload: string | null = null
  if (rawPayload !== null && rawPayload !== '') {
    if (typeof rawPayload !== 'string' || rawPayload.length > 512) return { error: 'Payload QRIS tidak valid.' }
    const checked = inspectStaticQris(rawPayload)
    if ('error' in checked) return checked
    qris_payload = rawPayload
  }
  return { name, active, callback_url, qris_payload }
}

function isHttpUrl(text: string) {
  try {
    const url = new URL(text)
    return (url.protocol === 'https:' || url.protocol === 'http:') && !!url.hostname && !url.username && !url.password
  } catch { return false }
}
