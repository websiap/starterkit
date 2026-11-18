import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { answer, idParam, userIdOf } from '../../../../http'

/** Deletes my answer (room leaders: anyone's), with its comments and cheers. */
export const DELETE: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json({ error: 'Jawaban tidak ditemukan.' }, 404)
  return answer(c, await database(c.env).ruangtimDeleteAnswer(userIdOf(c), id))
}
