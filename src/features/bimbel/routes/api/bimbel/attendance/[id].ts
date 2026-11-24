import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { badId, body, branchQuery, ids, reply, userId } from '@/features/bimbel/http'

/** A branch admin records or corrects a day of teacher `:id`: `{ date, status, checkIn?, checkOut?, note }`. */
export const PUT: Handler<Env> = async (c) => {
  const param = ids(c, 'id')
  const branch = branchQuery(c)
  if (!param) return badId(c)
  if (branch === false) return c.json({ error: 'Cabang tidak valid.' }, 400)
  const input = await body(c)
  if (input instanceof Response) return input
  return reply(c, await database(c.env).bimbelAttendanceSave(userId(c), branch, param.id, input))
}
