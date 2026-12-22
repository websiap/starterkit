import type { Handler } from 'hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

export const DELETE: Handler<Env> = async c => {
  const failure = await database(c.env).keepitRevokeKey(c.get('user').id, c.req.param('id')!)
  return failure ? c.json({ error: 'Kunci API tidak ditemukan.' }, 404) : c.json({ revoked: true })
}
