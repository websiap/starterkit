import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { badId, body, ids, reply, userId } from '@/features/bimbel/http'

/** `{ archived: true | false }`: archive or restore. */
export const POST: Handler<Env> = async (c) => {
  const param = ids(c, 'id')
  if (!param) return badId(c)
  const input = await body(c)
  if (input instanceof Response) return input
  if (typeof input.archived !== 'boolean') return c.json({ error: 'Isi permintaan tidak valid.' }, 400)
  return reply(c, await database(c.env).bimbelStudentArchive(userId(c), param.id, input.archived))
}
