import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

export const POST: Handler<Env> = async (c) => {
  const id = c.req.param('id') ?? ''
  const db = database(c.env)
  const conv = await db.sapabotGetConv(id)
  if (!conv) return c.json({ error: 'Percakapan tidak ditemukan.' }, 404)

  const body = (await c.req.json().catch(() => ({}))) as { summary?: unknown }
  const summary = typeof body?.summary === 'string' ? body.summary.trim() : ''
  await db.sapabotSetConvPaused(id, null)
  if (summary) {
    await db.sapabotAppendMessage({ conversationId: id, role: 'owner', content: `[Catatan tim]: ${summary}` })
  }
  return c.json({ ok: true })
}
