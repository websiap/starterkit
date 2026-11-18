import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { answer, idParam, userIdOf } from '../../../../../http'

/** I opened the announcement ("Diterima oleh"). */
export const POST: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json({ error: 'Pengumuman tidak ditemukan.' }, 404)
  return answer(c, await database(c.env).ruangtimReadPost(userIdOf(c), id))
}
