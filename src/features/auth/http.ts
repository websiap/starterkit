import { getCookie, setCookie } from 'hono/cookie'
import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { isBusy } from '@/server/lock'
import { APP_NAME, sessionDays } from '@/app.config'
import { database } from '@/server/db'
import type { AuthStatus } from './contract'

const cookie = `${APP_NAME.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_session`
export const sessionToken = (c: Context<Env>) => getCookie(c, cookie) ?? null
export function sessionCookie(c: Context<Env>, token: string, clear = false) {
  setCookie(c, cookie, token, { httpOnly: true, secure: new URL(c.req.url).protocol === 'https:', sameSite: 'Lax', path: '/', maxAge: clear ? 0 : sessionDays() * 86400 })
}

/**
 * Who is signed in, for this request. Like `authStatus`, and it also lets a session in use last longer (ProjectConfig
 * `sessionDays`): use it for a plugin's own pages that people visit signed in.
 */
export async function sessionStatus(c: Context<Env>): Promise<AuthStatus> {
  const { renew, ...status } = await database(c.env).authStatus(sessionToken(c))
  if (renew) c.set('renewSession', true)
  return status
}

/**
 * Renews the session `sessionStatus` found due, once the response is made. The cookie goes with the response and the
 * row is written after it, so a page never waits for a backup's write lock; if that write fails the session is still
 * due, and the next request tries again. Skipped, row and cookie both, for a response that cannot carry the cookie: a
 * WebSocket upgrade, one a shared cache may keep, and one that sets the session cookie itself (signing in or out).
 */
export function renewSession(c: Context<Env>) {
  const token = c.get('renewSession') ? sessionToken(c) : null
  if (!token || c.res.status === 101 || /\bpublic\b/i.test(c.res.headers.get('Cache-Control') ?? '')
    || c.res.headers.getSetCookie().some(value => value.startsWith(`${cookie}=`))) return
  sessionCookie(c, token)
  c.executionCtx.waitUntil(database(c.env).authRenewSession(token).catch(error => { if (!isBusy(error)) console.error(error) }))
}
/** The key rate limits count a caller under (`clientAddress`); 'local' when the request did not pass Cloudflare's edge. */
export const clientKey = (c: Context<Env>) => {
  const ip = c.req.header('CF-Connecting-IP')
  return ip ? clientAddress(ip) : 'local'
}

/**
 * An IPv6 address reduced to its /64 network (`2001:db8:0:1::/64`), since one subscriber usually holds a whole /64 and
 * could otherwise switch addresses to escape a limit. An IPv4 address, also one written as IPv6 (`::ffff:192.0.2.1`),
 * is kept whole; anything else is returned unchanged.
 */
export function clientAddress(ip: string): string {
  const value = ip.trim().toLowerCase()
  const v4 = /(?:^|:)(\d{1,3}(?:\.\d{1,3}){3})$/.exec(value)
  if (v4) return v4[1]
  const halves = value.split('::')
  if (halves.length > 2 || !/^[0-9a-f:]+$/.test(value)) return ip
  const [head, tail] = halves.map((half) => (half ? half.split(':') : []))
  const missing = tail === undefined ? 0 : 8 - head.length - tail.length
  if (missing < 0 || (tail !== undefined && missing === 0)) return ip
  const groups = tail === undefined ? head : [...head, ...Array<string>(missing).fill('0'), ...tail]
  if (groups.length !== 8 || groups.some((group) => !/^[0-9a-f]{1,4}$/.test(group))) return ip
  return `${groups.slice(0, 4).map((group) => parseInt(group, 16).toString(16)).join(':')}::/64`
}
export async function jsonInput(c: Context<Env>): Promise<Record<string, unknown> | null> {
  try { const value = await c.req.json(); return value && typeof value === 'object' && !Array.isArray(value) ? value : null } catch { return null }
}
