import type { Handler } from 'hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { reply } from '@/features/memokit/http'

export const POST: Handler<Env> = async c => {
  if (c.get('user').role !== 'admin') return c.json({ error: 'Hanya admin yang dapat menjalankan sinkronisasi.' }, 403)
  return reply(c, await database(c.env).memokitSyncVectors(c.get('user').id))
}
