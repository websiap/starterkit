import type { Handler } from 'hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { reply } from '@/features/memokit/http'

export const POST: Handler<Env> = async c => {
  if (c.get('user').role !== 'admin') return c.json({ error: 'Hanya admin yang dapat menjalankan siklus perawatan.' }, 403)
  return reply(c, await database(c.env).memokitDreamCycle(c.get('user').id))
}
