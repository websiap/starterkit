// Signed tokens the Worker checks (docs/feedback/SPEC.md, "SSO" and "Realtime"): a product's SSO JWT, and the
// short ticket a widget opens its WebSocket with (browsers cannot set headers on one). Runs in the Worker.
import { decryptSecret, settingsKeyUsable } from '@/features/settings/crypto'
import { database } from '@/server/db'
import { ssoSecretKey } from './http'
import type { SsoClaims } from './identity'

const encoder = new TextEncoder()

/** An SSO token's `exp` may lie at most this far ahead. Clocks may differ by `SKEW_S`. */
export const SSO_MAX_LIFETIME_S = 10 * 60
const SKEW_S = 30

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) return null
  try {
    const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - text.length % 4) % 4))
    return Uint8Array.from(binary, char => char.charCodeAt(0))
  } catch { return null }
}

export function toBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function json(part: string): Record<string, unknown> | null {
  const bytes = fromBase64Url(part)
  if (!bytes) return null
  try {
    const value: unknown = JSON.parse(new TextDecoder().decode(bytes))
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
  } catch { return null }
}

const hmacKey = (secret: Uint8Array<ArrayBuffer>, usage: 'sign' | 'verify') =>
  crypto.subtle.importKey('raw', secret, { name: 'HMAC', hash: 'SHA-256' }, false, [usage])

const field = (value: unknown, max: number) => typeof value === 'string' ? value.trim().slice(0, max) : ''

/** Why an SSO token was refused (tests name them; the route answers one message for all). */
export type SsoRefusal = 'malformed' | 'alg' | 'signature' | 'audience' | 'expired' | 'lifetime' | 'subject'

/**
 * Checks a product's SSO token: three parts, header `alg` HS256 only, an HMAC-SHA-256 signature by `secret`, `aud`
 * the product's slug, `exp` in the future and at most 10 minutes ahead, and a `sub`. Returns its claims.
 */
export async function verifySsoToken(token: string, secret: string, slug: string, now = Date.now()): Promise<{ claims: SsoClaims } | { refused: SsoRefusal }> {
  const parts = typeof token === 'string' && token.length <= 4096 ? token.split('.') : []
  if (parts.length !== 3) return { refused: 'malformed' }
  const [head, body, signature] = parts as [string, string, string]
  const header = json(head)
  const payload = json(body)
  const mac = fromBase64Url(signature)
  if (!header || !payload || !mac) return { refused: 'malformed' }
  if (header.alg !== 'HS256') return { refused: 'alg' }
  const key = await hmacKey(encoder.encode(secret), 'verify')
  if (!await crypto.subtle.verify('HMAC', key, mac, encoder.encode(`${head}.${body}`))) return { refused: 'signature' }
  const audience = Array.isArray(payload.aud) ? payload.aud : [payload.aud]
  if (!audience.includes(slug)) return { refused: 'audience' }
  const seconds = now / 1000
  if (typeof payload.exp !== 'number' || payload.exp <= seconds - SKEW_S) return { refused: 'expired' }
  if (payload.exp > seconds + SSO_MAX_LIFETIME_S + SKEW_S) return { refused: 'lifetime' }
  const sub = typeof payload.sub === 'number' ? String(payload.sub) : field(payload.sub, 200)
  if (!sub) return { refused: 'subject' }
  const avatar = field(payload.avatar, 500)
  return { claims: { sub, name: field(payload.name, 100), email: field(payload.email, 200), avatar: /^https:\/\//.test(avatar) ? avatar : '' } }
}

/** The product's SSO secret in plain text, or null when SSO is off (or SETTINGS_KEY cannot open it). */
export async function productSsoSecret(env: Cloudflare.Env, productId: number): Promise<string | null> {
  const stored = await database(env).feedbackSsoSecret(productId)
  if (!stored || !settingsKeyUsable(env.SETTINGS_KEY)) return null
  try { return await decryptSecret(env.SETTINGS_KEY, ssoSecretKey(productId), stored) } catch { return null }
}

// ---- WebSocket tickets ----

/** A widget's socket ticket lives this long: the widget asks for one right before it connects. */
export const TICKET_LIFETIME_MS = 60_000

/** The ticket key: HKDF-SHA-256 of SETTINGS_KEY with the info `feedback:ws-ticket`, so no new secret is needed. */
async function ticketKey(env: Cloudflare.Env, usage: 'sign' | 'verify'): Promise<CryptoKey> {
  if (!settingsKeyUsable(env.SETTINGS_KEY)) throw new Error('SETTINGS_KEY must be set to 64 hex characters.')
  const raw = new Uint8Array(env.SETTINGS_KEY.match(/../g)!.map(byte => Number.parseInt(byte, 16)))
  const base = await crypto.subtle.importKey('raw', raw, 'HKDF', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: encoder.encode('feedback:ws-ticket') }, base, 256)
  return hmacKey(new Uint8Array(bits), usage)
}

/** `<productId>.<visitorId>.<expires>.<signature>`. */
export async function signTicket(env: Cloudflare.Env, productId: number, visitorId: number, now = Date.now()): Promise<string> {
  const data = `${productId}.${visitorId}.${now + TICKET_LIFETIME_MS}`
  const mac = await crypto.subtle.sign('HMAC', await ticketKey(env, 'sign'), encoder.encode(data))
  return `${data}.${toBase64Url(new Uint8Array(mac))}`
}

/** The visitor a ticket was issued to for `productId`, or null (forged, expired, another product). */
export async function verifyTicket(env: Cloudflare.Env, productId: number, ticket: string, now = Date.now()): Promise<number | null> {
  const match = /^(\d{1,16})\.(\d{1,16})\.(\d{1,16})\.([A-Za-z0-9_-]{43})$/.exec(ticket)
  if (!match || Number(match[1]) !== productId || Number(match[3]) < now) return null
  const mac = fromBase64Url(match[4]!)
  if (!mac || !settingsKeyUsable(env.SETTINGS_KEY)) return null
  const valid = await crypto.subtle.verify('HMAC', await ticketKey(env, 'verify'), mac, encoder.encode(`${match[1]}.${match[2]}.${match[3]}`))
  return valid ? Number(match[2]) : null
}
