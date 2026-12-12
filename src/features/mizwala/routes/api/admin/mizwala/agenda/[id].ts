import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

export const DELETE: Handler<Env> = async c => {
  const id = Number(c.req.param('id'))
  if (!Number.isSafeInteger(id) || id < 1) return c.json({ error: 'ID tidak valid.' }, 400)
  const result = await database(c.env).mizwalaDeleteAgenda(id)
  return result ? c.json(result) : c.json({ error: 'Agenda tidak ditemukan.' }, 404)
}
