import { getCookie, setCookie } from 'hono/cookie'
import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { APP_NAME } from '@/app.config'

const cookie = `${APP_NAME.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_session`
export const sessionToken = (c: Context<Env>) => getCookie(c, cookie) ?? null
export function sessionCookie(c: Context<Env>, token: string, clear = false) {
  setCookie(c, cookie, token, { httpOnly: true, secure: new URL(c.req.url).protocol === 'https:', sameSite: 'Lax', path: '/', maxAge: clear ? 0 : 7 * 86400 })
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
