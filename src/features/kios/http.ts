// Small helpers shared by the kios routes (Worker side).
import type { Context } from 'hono'
import { getCookie, setCookie } from 'hono/cookie'
import { sessionHash } from '@/features/auth/server'
import type { Env } from '@/server/types'
import { BUYER_LIMITS } from './buyer'
import { removeUnused } from './media'
import type { Written } from './contract'
import { forgetStorefront } from './public-cache'
import { database } from '@/server/db'

/** A positive integer id from a route parameter or a JSON value, or null. */
export function idOf(value: unknown): number | null {
  const n = typeof value === 'string' && /^[1-9]\d{0,15}$/.test(value) ? Number(value) : value
  return typeof n === 'number' && Number.isSafeInteger(n) && n > 0 ? n : null
}

export const invalidId = (c: Context<Env>) => c.json({ error: 'ID tidak valid.' }, 400)
export const pageMissing = (c: Context<Env>) => c.json({ error: 'Halaman tidak ditemukan.' }, 404)
export const blockMissing = (c: Context<Env>) => c.json({ error: 'Blok tidak ditemukan.' }, 404)

/**
 * Answers a write: 404 for null, 422 with the rule's message, or the value. Deletes the images it left unused and
 * forgets this isolate's cached storefront.
 */
export async function answer<T>(c: Context<Env>, result: Written<T> | null, missing: (c: Context<Env>) => Response, status: 200 | 201 = 200) {
  if (!result) return missing(c)
  if (!result.ok) return c.json({ error: result.error }, 422)
  forgetStorefront()
  if (result.unusedKeys.length) c.executionCtx.waitUntil(removeUnused(c.env, result.unusedKeys))
  return c.json(result.value as object, status)
}

/** The site's origin, for links in emails. */
export const originOf = (c: Context<Env>) => new URL(c.req.url).origin

/** Sends the mail a write just queued, after the answer (the alarm retries what fails). */
export const deliverMailSoon = (c: Context<Env>) => c.executionCtx.waitUntil(database(c.env).kiosDeliverMail().catch(() => undefined))

/** Answers an order write: 404 for null, the failure's status and message, or the value. Forgets cached stock. */
export function orderAnswer<T>(c: Context<Env>, result: { ok: true; value: T } | { ok: false; error: string; status: 404 | 409 | 422 | 429 | 502; product?: object } | null, status: 200 | 201 = 200) {
  if (!result) return c.json({ error: 'Tidak ditemukan.' }, 404)
  if (!result.ok) {
    // The price moved on: what this isolate remembers is old too.
    if (result.product) forgetStorefront()
    return c.json({ error: result.error, product: result.product }, result.status)
  }
  forgetStorefront()
  deliverMailSoon(c)
  return c.json(result.value as object, status)
}

// The buyer's Area Pembeli session (SPEC 11): its own HttpOnly cookie, apart from the staff one, so a buyer session
// never opens /admin (TC-20). Copied from shopkit's customer cookie.
const BUYER_COOKIE = 'kios_pembeli'
/** The SHA-256 of the buyer's session token, as stored; null when there is none. */
export const buyerHash = (c: Context<Env>) => sessionHash(getCookie(c, BUYER_COOKIE) ?? null)
export function buyerCookie(c: Context<Env>, token: string | null) {
  setCookie(c, BUYER_COOKIE, token ?? '', { httpOnly: true, secure: new URL(c.req.url).protocol === 'https:', sameSite: 'Lax', path: '/', maxAge: token ? BUYER_LIMITS.sessionDays * 86400 : 0 })
}

/** A buyer's file, streamed from R2 through the Worker and never cached; 404 for null (not theirs, or missing). */
export async function download(c: Context<Env>, file: { key: string; name: string } | null) {
  const object = file ? await c.env.FILES.get(file.key) : null
  if (!file || !object) return c.text('Tidak ditemukan.', 404, { 'Cache-Control': 'no-store' })
  const ascii = file.name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_')
  return new Response(object.body, { headers: {
    'Content-Type': 'application/octet-stream', 'Content-Length': String(object.size), 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
    'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(file.name)}`,
  } })
}
