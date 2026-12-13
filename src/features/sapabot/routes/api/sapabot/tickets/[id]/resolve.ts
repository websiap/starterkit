import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

export const POST: Handler<Env> = async (c) => {
  const id = c.req.param('id') ?? ''
  const user = c.get('user')
  const ok = await database(c.env).sapabotResolveTicket(id, user?.id ?? null)
  if (!ok) return c.json({ error: 'Tiket tidak ditemukan.' }, 404)
  return c.json({ ok: true })
}
