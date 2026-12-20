// Worker-side helpers shared by the sites routes. Connection codes are made and hashed here, so the database only
// ever sees the token's SHA-256 hash (as server-manager's secrets.ts does).
import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { ENROLL_TOKEN_MS, SITE_MESSAGES, type Actor, type EnrollTicket, type Site } from './contract'
import { encodeConnectionCode } from './protocol'

const hex = (bytes: Uint8Array) => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')

export const sha256 = async (value: string) => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))))

export function actorOf(c: Context<Env>): Actor {
  const user = c.get('user')
  return { id: user.id, role: user.role, name: user.display_name || user.username }
}

/** A fresh one-time token: its hash and expiry for the database, and the code to show the admin once. */
export async function enrollToken(c: Context<Env>) {
  const token = hex(crypto.getRandomValues(new Uint8Array(32)))
  const expiresAt = new Date(Date.now() + ENROLL_TOKEN_MS).toISOString()
  return {
    hash: await sha256(token),
    expiresAt,
    ticket: (site: Site, publicKey = site.public_key): EnrollTicket => ({
      site,
      code: encodeConnectionCode({ dashboard: new URL(c.req.url).origin, site: site.id, publicKey, token }),
      public_key: publicKey,
      expires_at: expiresAt,
    }),
  }
}

/** A positive integer: the `:id` of a route (a site, a schedule) or another parameter (`user`), else null. */
export function routeId(c: Context<Env>, name = 'id'): number | null {
  const id = c.req.param(name)
  return id && /^[1-9]\d{0,15}$/.test(id) && Number.isSafeInteger(Number(id)) ? Number(id) : null
}
export const siteId = routeId

export const notFound = (c: Context<Env>) => c.json({ error: SITE_MESSAGES.notFound }, 404)
export const scheduleNotFound = (c: Context<Env>) => c.json({ error: SITE_MESSAGES.scheduleNotFound }, 404)
export const clientNotFound = (c: Context<Env>) => c.json({ error: SITE_MESSAGES.clientNotFound }, 404)
