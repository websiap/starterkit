import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { badId, body, ids, reply, userId } from '@/features/bimbel/http'

/** Assign: `{ teacherId }`. */
export const PUT: Handler<Env> = async (c) => {
  const param = ids(c, 'id')
  if (!param) return badId(c)
  const input = await body(c)
  if (input instanceof Response) return input
  return reply(c, await database(c.env).bimbelAssign(userId(c), param.id, input))
}

/** Unassign. */
export const DELETE: Handler<Env> = async (c) => {
  const param = ids(c, 'id')
  return param ? reply(c, await database(c.env).bimbelUnassign(userId(c), param.id)) : badId(c)
}
