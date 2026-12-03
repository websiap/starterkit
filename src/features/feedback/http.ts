import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { clientKey } from '@/features/auth/http'
import { database } from '@/server/db'

/** A positive integer from a path parameter or a query/body value, or null. */
export function positiveId(value: unknown): number | null {
  const text = typeof value === 'number' ? String(value) : value
  return typeof text === 'string' && /^[1-9]\d{0,15}$/.test(text) && Number.isSafeInteger(Number(text)) ? Number(text) : null
}
export const idParam = (c: Context<Env>, name = 'id') => positiveId(c.req.param(name))

export const bad = (c: Context<Env>, error: string) => c.json({ error }, 400)
export const invalid = (c: Context<Env>, errors: Record<string, string>) => c.json({ error: Object.values(errors)[0], errors }, 400)
export const invalidId = (c: Context<Env>) => bad(c, 'ID tidak valid.')
export const productMissing = (c: Context<Env>) => c.json({ error: 'Produk tidak ditemukan.' }, 404)
export const boardMissing = (c: Context<Env>) => c.json({ error: 'Papan tidak ditemukan.' }, 404)

/** Counts this caller's use of an action in one product; false once over `limit` in `windowMs`. */
export const allowed = (c: Context<Env>, productId: number, action: string, limit: number, windowMs: number) =>
  database(c.env).feedbackRateAllowed(`${productId}:${action}:${clientKey(c)}`, limit, windowMs)
export const tooMany = (c: Context<Env>) => c.json({ error: 'Terlalu banyak permintaan. Coba lagi beberapa menit lagi.' }, 429)

/** The additional data the SSO secret is encrypted with, so a ciphertext copied to another product does not decrypt. */
export const ssoSecretKey = (productId: number) => `feedback.sso:${productId}`

/** The header a visitor's browser sends its token in (made by the browser: 32 random bytes, base64url). */
export const VISITOR_HEADER = 'X-Feedback-Visitor'
const TOKEN = /^[A-Za-z0-9_-]{43}$/

/** `SHA-256(product_id:token)` in hex, or null for a token of any other shape. */
export async function visitorTokenHash(productId: number, token: string): Promise<string | null> {
  if (!TOKEN.test(token)) return null
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${productId}:${token}`))
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('')
}

/** The hashed visitor token of a request: null without one, 'invalid' for a malformed one (answer 400). */
export async function requestVisitor(c: Context<Env>, productId: number): Promise<string | null | 'invalid'> {
  const token = c.req.header(VISITOR_HEADER)
  if (token === undefined || token === '') return null
  return await visitorTokenHash(productId, token) ?? 'invalid'
}
