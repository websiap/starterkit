import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { answer, idParam, userIdOf } from '../../../../../http'

/** The room's lists, labels, and the cards I can see. */
export const GET: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json({ error: 'Ruang tidak ditemukan.' }, 404)
  return answer(c, await database(c.env).ruangtimGetBoard(userIdOf(c), id))
}
