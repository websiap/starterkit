// A paired kiosk screen's secret lives in an httpOnly cookie (same pattern as mizwala): scripts never read it,
// and only its SHA-256 reaches the database. Re-sent on state/queue polls so an active screen never expires.
import type { Context } from 'hono'
import { getCookie, setCookie } from 'hono/cookie'
import type { Env } from '@/server/types'
import { sha256Hex } from './screens'

export const SCREEN_COOKIE = 'resto_screen'
const MAX_AGE = 400 * 24 * 60 * 60

export const screenSecret = (c: Context<Env>) => getCookie(c, SCREEN_COOKIE) ?? null

/** The hash of the screen's secret, or an empty string without a valid cookie (matches no screen). */
export const screenHash = async (c: Context<Env>) => {
  const secret = screenSecret(c)
  return secret && /^[a-f0-9]{64}$/.test(secret) ? sha256Hex(secret) : ''
}

export function keepScreenCookie(c: Context<Env>, secret: string) {
  setCookie(c, SCREEN_COOKIE, secret, {
    httpOnly: true,
    secure: new URL(c.req.url).protocol === 'https:',
    sameSite: 'Strict',
    path: '/',
    maxAge: MAX_AGE,
  })
}

export function newScreenSecret(): string {
  return [...crypto.getRandomValues(new Uint8Array(32))].map(byte => byte.toString(16).padStart(2, '0')).join('')
}
