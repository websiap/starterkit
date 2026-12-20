import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

export const GET: Handler<Env> = async (c) => {
  const membership = await database(c.env).alurkerjaGetMembership(c.get('user').id)
  if (!membership) return c.json({ error: 'Pengguna tidak ditemukan.' }, 404)
  return c.json(membership)
}
