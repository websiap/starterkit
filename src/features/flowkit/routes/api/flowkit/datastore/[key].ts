import type { Handler } from 'hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

export const DELETE: Handler<Env> = async (c) => {
  const user = c.get('user')!
  const key = decodeURIComponent(c.req.param('key') ?? '').trim()
  if (!key) return c.json({ error: 'Entri datastore tidak ditemukan.' }, 404)
  const deleted = await database(c.env).flowkitDeleteDatastore(user.id, key)
  if (!deleted) return c.json({ error: 'Entri datastore tidak ditemukan.' }, 404)
  return c.json({ ok: true })
}
