import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

export const POST: Handler<Env> = async (c) => {
  const ok = await database(c.env).sapabotSetSuggestionStatus(c.req.param('id') ?? '', 'dismissed')
  if (!ok) return c.json({ error: 'Usulan tidak ditemukan.' }, 404)
  return c.json({ ok: true })
}
