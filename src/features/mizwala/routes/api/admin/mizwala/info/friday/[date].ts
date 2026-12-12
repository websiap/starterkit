import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

export const DELETE: Handler<Env> = async (c) => {
  const date = c.req.param('date') ?? ''
  const result = /^\d{4}-\d{2}-\d{2}$/.test(date) ? await database(c.env).mizwalaDeleteFriday(date) : null
  return result ? c.json(result) : c.json({ error: 'Petugas Jumat tidak ditemukan.' }, 404)
}
