import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { badId, idParam, reply, userId } from '@/features/schoolpay/http'

/** The payments that paid one invoice line (the history a line opens with). */
export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return badId(c)
  return reply(c, await database(c.env).schoolpayLinePayments(userId(c), id))
}
