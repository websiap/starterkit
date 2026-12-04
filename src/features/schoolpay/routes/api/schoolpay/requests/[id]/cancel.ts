import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { badId, idParam, reply, userId } from '@/features/schoolpay/http'

/** The guardian withdraws a pending request. */
export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return badId(c)
  return reply(c, await database(c.env).schoolpayRequestCancel(userId(c), id))
}
