import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

export const POST: Handler<Env> = async (c) => {
  const body = (await c.req.json().catch(() => null)) as { tool?: unknown } | null
  const tool = typeof body?.tool === 'string' ? body.tool.trim() : ''
  const res = await database(c.env).sapabotToggleTool(tool)
  if (!res.ok) return c.json({ error: 'Tool tidak ditemukan.' }, 404)
  return c.json(res)
}
