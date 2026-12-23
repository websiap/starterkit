import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { badId, body, ids, reply, userId } from '@/features/bimbel/http'

/** `{ status: 'aktif' | 'cuti' | 'keluar', date, waive }`. `date`: the first day of the leave, or back from it. */
export const POST: Handler<Env> = async (c) => {
  const param = ids(c, 'id')
  if (!param) return badId(c)
  const input = await body(c)
  if (input instanceof Response) return input
  return reply(c, await database(c.env).bimbelStudentStatus(userId(c), param.id, input))
}
