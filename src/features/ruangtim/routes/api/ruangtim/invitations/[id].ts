import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { answer, idParam, userIdOf } from '../../../../http'

/** Revokes an open invitation: its link stops working. */
export const DELETE: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json({ error: 'Undangan tidak ditemukan.' }, 404)
  return answer(c, await database(c.env).ruangtimRevokeInvitation(userIdOf(c), id))
}
