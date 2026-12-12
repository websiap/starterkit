// The TV's secret lives in an httpOnly cookie, so the snapshot request and the socket carry it without script access.
// Only its SHA-256 reaches the database. Re-sent with every snapshot, so a screen that syncs never sees it expire
// (browsers cap cookies at 400 days).
import type { Context } from 'hono'
import { getCookie, setCookie } from 'hono/cookie'
import type { Env } from '@/server/types'
import { sha256Hex } from './screens'

export const SCREEN_COOKIE = 'mizwala_screen'
const MAX_AGE = 400 * 24 * 60 * 60

export const screenSecret = (c: Context<Env>) => getCookie(c, SCREEN_COOKIE) ?? null

/** The hash of the TV's secret, or an empty string without one (which matches no screen). */
export const screenHash = async (c: Context<Env>) => {
  const secret = screenSecret(c)
  return secret && /^[a-f0-9]{64}$/.test(secret) ? sha256Hex(secret) : ''
}

export function keepScreenCookie(c: Context<Env>, secret: string) {
  setCookie(c, SCREEN_COOKIE, secret, { httpOnly: true, secure: new URL(c.req.url).protocol === 'https:', sameSite: 'Strict', path: '/', maxAge: MAX_AGE })
}

export function newScreenSecret(): string {
  return [...crypto.getRandomValues(new Uint8Array(32))].map(byte => byte.toString(16).padStart(2, '0')).join('')
}
