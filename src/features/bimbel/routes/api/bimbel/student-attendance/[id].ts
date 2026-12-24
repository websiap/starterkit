import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { badId, body, ids, reply, userId } from '@/features/bimbel/http'

/** `{ note }`, or `{ enrollmentId }` to move the record to another program of the student. */
export const PATCH: Handler<Env> = async (c) => {
  const param = ids(c, 'id')
  if (!param) return badId(c)
  const input = await body(c)
  return input instanceof Response ? input : reply(c, await database(c.env).bimbelLessonChange(userId(c), param.id, input))
}

export const DELETE: Handler<Env> = async (c) => {
  const param = ids(c, 'id')
  return param ? reply(c, await database(c.env).bimbelLessonDelete(userId(c), param.id)) : badId(c)
}
