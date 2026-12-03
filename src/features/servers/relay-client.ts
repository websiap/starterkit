import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { ENROLL_TOKEN_MS, installCommand, type EnrollTicket, type Server } from './contract'
import { randomSecret, sha256 } from './secrets'

// Worker-side helpers shared by the servers routes.

/** The relay object of a server. */
export const relayOf = (env: Cloudflare.Env, serverId: number) => env.RELAY.getByName(String(serverId))

/** A fresh one-time token: its hash for the database, and what to show the admin once. */
export async function enrollToken(c: Context<Env>) {
  const token = randomSecret()
  const expiresAt = Date.now() + ENROLL_TOKEN_MS
  return {
    hash: await sha256(token),
    expiresAt,
    ticket: (server: Server): EnrollTicket => ({ server, command: installCommand(new URL(c.req.url).origin, token), expires_at: new Date(expiresAt).toISOString() }),
  }
}

export const notFound = (c: Context<Env>) => c.json({ error: 'Server tidak ditemukan.' }, 404)
export const badId = (c: Context<Env>) => c.json({ error: 'ID tidak valid.' }, 400)
export const badName = (c: Context<Env>) => c.json({ error: 'Isi nama server (maks. 100 karakter).' }, 400)
