import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

export const DELETE: Handler<Env> = async (c) => {
  const model = decodeURIComponent(c.req.param('model') ?? '')
  const ok = await database(c.env).sapabotDeleteAiPrice(model)
  if (!ok) return c.json({ error: 'Tarif model tidak ditemukan.' }, 404)
  return c.json({ ok: true })
}
