import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { answer, idParam, userIdOf } from '../../../../../../http'

/** A temporary password, answered once; the person must change it at their next sign-in. */
export const POST: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json({ error: 'Orang tidak ditemukan.' }, 404)
  return answer(c, await database(c.env).ruangtimResetPassword(userIdOf(c), id))
}
