import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { answer, idParam, userIdOf } from '../../../../../http'

/** Ringkasan: the latest of each feature. */
export const GET: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json({ error: 'Ruang tidak ditemukan.' }, 404)
  return answer(c, await database(c.env).ruangtimRoomOverview(userIdOf(c), id))
}
