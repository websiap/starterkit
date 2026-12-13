import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

export const PUT: Handler<Env> = async (c) => {
  const body = (await c.req.json().catch(() => null)) as { level?: unknown } | null
  const level = body?.level === 'copilot' ? 'copilot' : 'manual'
  await database(c.env).sapabotSetAutonomy(level)
  return c.json({ ok: true, autonomy: level })
}
