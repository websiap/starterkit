// Small helpers shared by Shopkit's API routes.
import type { Context } from 'hono'
import { getCookie, setCookie } from 'hono/cookie'
import { APP_NAME } from '@/app.config'
import { sessionHash } from '@/features/auth/server'
import { SESSION_DAYS } from './customer-auth'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import type { Notify } from './notifications'
import { toCsv, toXlsx, type Table } from './table-file'

export const PRODUCT_CODE = /^P-[A-Za-z0-9]{5}$/

/** A positive integer path parameter, or null. */
export function idParam(c: Context<Env>, name = 'id'): number | null {
  const id = c.req.param(name)
  return id && /^[1-9]\d{0,15}$/.test(id) && Number.isSafeInteger(Number(id)) ? Number(id) : null
}

export const productMissing = (c: Context<Env>) => c.json({ error: 'Produk tidak ditemukan.' }, 404)
export const notFound = (c: Context<Env>, what: string) => c.json({ error: `${what} tidak ditemukan.` }, 404)
export const invalidRequest = (c: Context<Env>) => c.json({ error: 'Permintaan tidak valid.' }, 400)

/** The answer of a buyer's action on an order (report, cancel, refund). */
export const buyerAnswer = (c: Context<Env>, result: { ok: true } | { status: 404 | 409 | 429; error: string } | { errors: Record<string, string> }) =>
  'ok' in result ? c.json({ ok: true }) : 'errors' in result ? c.json(result, 422) : c.json({ error: result.error }, result.status)

/** The answer of a PO List call: the record, field errors (422), or a refusal (404 while the feature is off). */
export const poAnswer = (c: Context<Env>, result: object | { errors: Record<string, string> } | { status: 401 | 404 | 409; error: string; orders?: string[] }, created: 200 | 201 = 200) =>
  'errors' in result ? c.json(result, 422) : 'error' in result ? c.json({ error: result.error, ...(result.orders ? { orders: result.orders } : {}) }, result.status) : c.json(result, created)

// The storefront customer's session cookie, apart from the staff one (`<app>_session`).
const CUSTOMER_COOKIE = `${APP_NAME.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_customer`
/** The SHA-256 of the customer's session token, as stored; null when there is none. */
export const customerHash = (c: Context<Env>) => sessionHash(getCookie(c, CUSTOMER_COOKIE) ?? null)
export function customerCookie(c: Context<Env>, token: string | null, maxAge = SESSION_DAYS * 86400) {
  setCookie(c, CUSTOMER_COOKIE, token ?? '', { httpOnly: true, secure: new URL(c.req.url).protocol === 'https:', sameSite: 'Lax', path: '/', maxAge: token ? maxAge : 0 })
}
/** Answers a customer-account result: a session sets the cookie; field errors are 422. */
export function accountAnswer(c: Context<Env>, result: { token: string } | { ok: true } | { errors: Record<string, string> } | { error: string; status: 400 | 401 | 422 | 429 | 503 }, created = false) {
  if ('token' in result) { customerCookie(c, result.token); return c.json({ ok: true }, created ? 201 : 200) }
  if ('ok' in result) return c.json(result)
  if ('errors' in result) return c.json(result, 422)
  return c.json({ error: result.error }, result.status)
}
/** Delivers queued mail after the answer, without making it wait, then points the alarm at any retry. */
export const mailDeliverSoon = (c: Context<Env>) => {
  const db = database(c.env)
  // A failed send waits for a retry: point the alarm at it.
  c.executionCtx.waitUntil(db.mailDeliver().catch(() => undefined).then(() => db.shopkitScheduleAlarm()).catch(() => undefined))
}

/** For a staff action that may email the buyer: Kirim Email is `sendEmail` in the body, ticked unless it is `false`. */
export const staffNotify = (c: Context<Env>, body: unknown): Notify => ({
  origin: new URL(c.req.url).origin, actorId: c.get('user').id, email: (body as { sendEmail?: unknown } | null)?.sendEmail !== false,
})

/** A table as a download: `?format=xlsx`, else CSV. */
export function tableDownload(c: Context<Env>, table: Table, name: string, sheet: string) {
  const format = c.req.query('format') === 'xlsx' ? 'xlsx' : 'csv'
  const headers = { 'Content-Disposition': `attachment; filename="${name}.${format}"`, 'Cache-Control': 'no-store' }
  return format === 'xlsx'
    ? new Response(toXlsx(table, sheet), { headers: { ...headers, 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' } })
    : new Response(toCsv(table), { headers: { ...headers, 'Content-Type': 'text/csv; charset=utf-8' } })
}
