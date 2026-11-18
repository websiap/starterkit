import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { answer, idParam, userIdOf } from '../../../../../http'

/** `?type=cards|lists&q=`: archived cards or lists of the room. */
export const GET: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json({ error: 'Ruang tidak ditemukan.' }, 404)
  const q = (c.req.query('q') ?? '').slice(0, 100)
  const db = database(c.env)
  return answer(c, c.req.query('type') === 'lists' ? await db.ruangtimArchivedLists(userIdOf(c), id, q) : await db.ruangtimArchivedCards(userIdOf(c), id, q))
}
