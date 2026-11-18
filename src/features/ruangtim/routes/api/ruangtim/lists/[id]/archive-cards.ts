import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { answer, idParam, userIdOf } from '../../../../../http'

/** Archives every card of the list; answers their ids (for "Urungkan"). */
export const POST: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json({ error: 'List tidak ditemukan.' }, 404)
  return answer(c, await database(c.env).ruangtimArchiveListCards(userIdOf(c), id))
}
