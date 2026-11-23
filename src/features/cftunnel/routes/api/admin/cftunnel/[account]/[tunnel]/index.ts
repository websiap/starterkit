import type { Context, Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { parseSave } from '@/features/cftunnel/contract'
import { database } from '@/server/db'

const TUNNEL_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/** The account and tunnel of the path, or null when either is malformed. */
export const tunnelPath = (c: Context<Env>) => {
  const account = c.req.param('account'), tunnel = c.req.param('tunnel')
  return account && /^[0-9a-f]{32}$/.test(account) && tunnel && TUNNEL_ID.test(tunnel) ? { account, tunnel } : null
}
export const notFound = (c: Context<Env>) => c.json({ error: 'Tunnel tidak ditemukan di akun ini.' }, 404)

/** The configuration, live from Cloudflare. */
export const GET: Handler<Env> = async (c) => {
  const path = tunnelPath(c)
  if (!path) return notFound(c)
  const result = await database(c.env).cftunnelConfig(path.account, path.tunnel)
  if (!result.ok) return c.json({ error: result.error }, result.status)
  const { ok: _ok, ...config } = result
  return c.json(config)
}

/** Saves the ingress (and reconciles DNS when asked). 409 when the configuration changed since it was read. */
export const PUT: Handler<Env> = async (c) => {
  const path = tunnelPath(c)
  if (!path) return notFound(c)
  const input = parseSave(await jsonInput(c))
  if (typeof input === 'string') return c.json({ error: input }, 400)
  const result = await database(c.env).cftunnelSave(path.account, path.tunnel, input)
  if (!result.ok) return c.json({ error: result.error }, result.status)
  const { ok: _ok, ...saved } = result
  return c.json(saved)
}
