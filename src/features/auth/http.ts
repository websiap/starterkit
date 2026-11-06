import { getCookie, setCookie } from 'hono/cookie'
import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { APP_NAME } from '@/app.config'

const cookie = `${APP_NAME.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_session`
export const sessionToken = (c: Context<Env>) => getCookie(c, cookie) ?? null
export function sessionCookie(c: Context<Env>, token: string, clear = false) {
  setCookie(c, cookie, token, { httpOnly: true, secure: new URL(c.req.url).protocol === 'https:', sameSite: 'Lax', path: '/', maxAge: clear ? 0 : 7 * 86400 })
}
export const clientKey = (c: Context<Env>) => c.req.header('CF-Connecting-IP') ?? 'local'
export async function jsonInput(c: Context<Env>): Promise<Record<string, unknown> | null> {
  try { const value = await c.req.json(); return value && typeof value === 'object' && !Array.isArray(value) ? value : null } catch { return null }
}
