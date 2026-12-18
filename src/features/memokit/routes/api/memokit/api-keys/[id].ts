import type { Handler } from 'hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

export const DELETE: Handler<Env> = async c => {
  const id = Number(c.req.param('id'))
  if (!Number.isSafeInteger(id) || id < 1) return c.json({ error: 'Kunci API tidak ditemukan.' }, 404)
  const result = await database(c.env).memokitRevokeKey(c.get('user').id, id)
  return result ? c.json(result) : c.json({ error: 'Kunci API tidak ditemukan.' }, 404)
}
