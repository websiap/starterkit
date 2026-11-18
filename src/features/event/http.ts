import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { clientKey, sessionToken } from '@/features/auth/http'
import { database } from '@/server/db'
import type { CheckinWho } from './checkin'

/** A positive integer path parameter, or null. */
export function idParam(c: Context<Env>, name = 'id'): number | null {
  const value = c.req.param(name)
  return value && /^[1-9]\d{0,15}$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : null
}

export const invalidId = (c: Context<Env>) => c.json({ error: 'ID tidak valid.' }, 400)
export const bad = (c: Context<Env>, error: string) => c.json({ error }, 400)
export const eventMissing = (c: Context<Env>) => c.json({ error: 'Acara tidak ditemukan.' }, 404)
export const dateMissing = (c: Context<Env>) => c.json({ error: 'Jadwal tidak ditemukan.' }, 404)

/** Signed-in staff may open a draft event's public page with `?pratinjau`. */
export async function canPreview(c: Context<Env>): Promise<boolean> {
  if (c.req.query('pratinjau') === undefined) return false
  const { user } = await database(c.env).authStatus(sessionToken(c))
  return !!user && !user.must_change_password
}

/** Counts this caller's use of a public action; false once over `limit` in `windowMs`. */
export const allowed = (c: Context<Env>, action: string, limit: number, windowMs: number) =>
  database(c.env).eventRateAllowed(`${action}:${clientKey(c)}`, limit, windowMs)
export const tooMany = (c: Context<Env>) => c.json({ error: 'Terlalu banyak permintaan. Coba lagi beberapa menit lagi.' }, 429)

/** The order's code from the path and its secret token from `?t=`. */
export const orderKey = (c: Context<Env>) => ({ code: (c.req.param('code') ?? '').toUpperCase(), token: c.req.query('t') ?? '' })
export const orderMissing = (c: Context<Env>) => c.json({ error: 'Pesanan tidak ditemukan. Periksa tautannya.' }, 404)

export const staffOrderMissing = (c: Context<Env>) => c.json({ error: 'Pesanan tidak ditemukan.' }, 404)
export const attendeeMissing = (c: Context<Env>) => c.json({ error: 'Peserta tidak ditemukan.' }, 404)

/** A CSV download named `<name>-<YYYY-MM-DD>.csv`. */
export const csvFile = (text: string, name: string) => new Response(text, { headers: {
  'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}-${new Date().toISOString().slice(0, 10)}.csv"`, 'Cache-Control': 'no-store',
} })

/**
 * Who calls the check-in app: signed-in staff (Pengelola or Petugas), or a link session from the access code, sent as
 * `X-Checkin-Token` (or `?s=` on the socket, which cannot send headers). Null for neither.
 */
export async function checkinWho(c: Context<Env>): Promise<CheckinWho | null> {
  const { user } = await database(c.env).authStatus(sessionToken(c))
  if (user && !user.must_change_password) return { staff: true, actor: user.username }
  const token = c.req.header('X-Checkin-Token') ?? c.req.query('s') ?? ''
  return /^[A-Za-z0-9]{32}$/.test(token) ? { staff: false, token } : null
}
export const checkinCode = (c: Context<Env>) => (c.req.param('code') ?? '').toUpperCase()
export const checkinDenied = (c: Context<Env>) => c.json({ error: 'Masukkan kode akses check-in.', login: true }, 401)
