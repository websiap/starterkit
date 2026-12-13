import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

export const POST: Handler<Env> = async (c) => {
  const body = (await c.req.json().catch(() => null)) as { paused?: unknown } | null
  const paused = Boolean(body?.paused)
  await database(c.env).sapabotSetGlobalPause(paused)
  return c.json({ ok: true, paused })
}
