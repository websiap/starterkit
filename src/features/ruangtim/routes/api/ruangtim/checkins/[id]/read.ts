import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { answer, idParam, userIdOf } from '../../../../../http'

/** I opened the check-in: my notifications about its rounds are read. */
export const POST: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json({ error: 'Pertanyaan tidak ditemukan.' }, 404)
  return answer(c, await database(c.env).ruangtimReadCheckin(userIdOf(c), id))
}
