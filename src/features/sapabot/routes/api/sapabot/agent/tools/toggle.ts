import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** What the bot may do is part of Agen Saya: the owner's alone, like its settings. */
export const POST: Handler<Env> = async (c) => {
  if (c.get('user').role !== 'admin') return c.json({ error: 'Hanya Pemilik yang bisa mengubah ini.' }, 403)
  const body = (await c.req.json().catch(() => null)) as { tool?: unknown } | null
  const tool = typeof body?.tool === 'string' ? body.tool.trim() : ''
  const res = await database(c.env).sapabotToggleTool(tool)
  if (!res.ok) return c.json({ error: 'Tool tidak ditemukan.' }, 404)
  return c.json(res)
}
