import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { badId, idParam, reply, userId } from '@/features/schoolpay/http'

/** A student's open lines and savings balance, for the cashier. */
export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return badId(c)
  return reply(c, await database(c.env).schoolpayCashierStudent(userId(c), id))
}
