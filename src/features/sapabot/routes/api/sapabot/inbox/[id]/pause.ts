import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { SPAM_SNOOZE_MS } from '@/features/sapabot/conversations'

export const POST: Handler<Env> = async (c) => {
  const id = c.req.param('id') ?? ''
  const db = database(c.env)
  const conv = await db.sapabotGetConv(id)
  if (!conv) return c.json({ error: 'Percakapan tidak ditemukan.' }, 404)
  await db.sapabotSetConvPaused(id, Date.now() + SPAM_SNOOZE_MS)
  return c.json({ ok: true })
}
