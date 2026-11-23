import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { probe } from '@/features/cftunnel/check'
import { database } from '@/server/db'

/** Most hostnames per request: each is one subrequest, and a request may make only 50 on the Free plan. */
const MAX = 8

/** `{ hostnames }`: probes those the snapshot knows (others are left out of the answer). */
export const POST: Handler<Env> = async (c) => {
  const list = (await jsonInput(c))?.hostnames
  if (!Array.isArray(list) || !list.length || list.length > MAX || !list.every((h) => typeof h === 'string' && h.length <= 253)) return c.json({ error: `Kirim 1–${MAX} hostname.` }, 400)
  const known = await database(c.env).cftunnelKnownHosts([...new Set(list as string[])])
  return c.json(await Promise.all(known.map(probe)))
}
