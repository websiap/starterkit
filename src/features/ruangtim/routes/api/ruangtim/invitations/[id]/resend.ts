import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { answer, idParam, originOf, userIdOf } from '../../../../../http'

/** A new link for an open or expired invitation (the old link stops working). Optional body `{ sendEmail }`. */
export const POST: Handler<Env> = async c => {
  const id = idParam(c)
  if (!id) return c.json({ error: 'Undangan tidak ditemukan.' }, 404)
  const body = await jsonInput(c)
  return answer(c, await database(c.env).ruangtimResendInvitation(userIdOf(c), originOf(c), id, body?.sendEmail === true))
}
