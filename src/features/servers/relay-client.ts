import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { agentSupportsLinuxUser, agentSupportsSelfUninstall, agentSupportsSelfUpdate, DELETED_SERVERS, ENROLL_TOKEN_MS, installCommand, parseId, type EnrollTicket, type Server, type ServerView } from './contract'
import { randomSecret, sha256 } from './secrets'

// Worker-side helpers shared by the servers routes.

/** The relay object of a server. */
export const relayOf = (env: Cloudflare.Env, serverId: number) => env.RELAY.getByName(String(serverId))

/** The server with its latest metrics and agent capabilities, asked from its relay when it is online. */
export async function withMetrics(env: Cloudflare.Env, server: Server): Promise<ServerView> {
  if (!server.online) return { ...server, metrics: null, linux_user_supported: false, self_update_supported: false, self_uninstall_supported: false }
  try {
    const status = await relayOf(env, server.id).status()
    return {
      ...server,
      metrics: status.metrics,
      linux_user_supported: agentSupportsLinuxUser(status.hello),
      self_update_supported: agentSupportsSelfUpdate(status.hello),
      self_uninstall_supported: agentSupportsSelfUninstall(status.hello),
    }
  } catch {
    return { ...server, metrics: null, linux_user_supported: false, self_update_supported: false, self_uninstall_supported: false }
  }
}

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

/** Parses a server route param as a numeric id, or `null` for `deleted` (admin routes). */
export function parseServerScope(raw: string | undefined): { ok: true; serverId: number | null } | { ok: false } {
  if (raw === DELETED_SERVERS) return { ok: true, serverId: null }
  const id = parseId(raw)
  return id === null ? { ok: false } : { ok: true, serverId: id }
}

export const notFound = (c: Context<Env>) => c.json({ error: 'Server tidak ditemukan.' }, 404)
export const badId = (c: Context<Env>) => c.json({ error: 'ID tidak valid.' }, 400)
export const badName = (c: Context<Env>) => c.json({ error: 'Isi nama server (maks. 100 karakter).' }, 400)
