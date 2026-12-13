import type { Handler } from 'hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

export const GET: Handler<Env> = async (c) => {
  const user = c.get('user')!
  const id = Number(c.req.param('id'))
  if (!Number.isSafeInteger(id) || id <= 0) return c.json({ error: 'Riwayat eksekusi tidak ditemukan.' }, 404)
  const execution = await database(c.env).flowkitGetExecution(user.id, id)
  if (!execution) return c.json({ error: 'Riwayat eksekusi tidak ditemukan.' }, 404)
  return c.json({ execution })
}
