import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

export const GET: Handler<Env> = async (c) => {
  const id = c.req.param('id') ?? ''
  const db = database(c.env)
  const conversation = await db.sapabotGetConv(id)
  if (!conversation) return c.json({ error: 'Percakapan tidak ditemukan.' }, 404)
  const [messages, isPaused] = await Promise.all([
    db.sapabotLastMessages(id, 60),
    db.sapabotIsConvPaused(id),
  ])
  return c.json({ conversation: { ...conversation, is_paused: isPaused }, messages })
}
