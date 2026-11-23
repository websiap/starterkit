import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { parseSave } from '@/features/cftunnel/contract'
import { database } from '@/server/db'
import { notFound, tunnelPath } from './index'

/** What a save would change (routes and DNS), without writing anything. */
export const POST: Handler<Env> = async (c) => {
  const path = tunnelPath(c)
  if (!path) return notFound(c)
  const input = parseSave(await jsonInput(c))
  if (typeof input === 'string') return c.json({ error: input }, 400)
  const result = await database(c.env).cftunnelPreview(path.account, path.tunnel, input)
  if (!result.ok) return c.json({ error: result.error }, result.status)
  const { ok: _ok, ...plan } = result
  return c.json(plan)
}
