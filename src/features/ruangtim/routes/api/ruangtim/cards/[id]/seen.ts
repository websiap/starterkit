import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { answer, idParam, userIdOf } from '../../../../../http'

/** "Dilihat oleh": I opened the card. */
export const POST: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json({ error: 'Tugas tidak ditemukan.' }, 404)
  return answer(c, await database(c.env).ruangtimMarkCardSeen(userIdOf(c), id))
}
