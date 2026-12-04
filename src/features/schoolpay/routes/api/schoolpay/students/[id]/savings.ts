import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { dateValue } from '@/features/schoolpay/contract'
import { badId, idParam, reply, userId } from '@/features/schoolpay/http'

/** Balance and entries with the running balance; `?from=&to=` limits the entries to a period (a statement). */
export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return badId(c)
  return reply(c, await database(c.env).schoolpayStudentSavings(userId(c), id, dateValue(c.req.query('from')), dateValue(c.req.query('to'))))
}
