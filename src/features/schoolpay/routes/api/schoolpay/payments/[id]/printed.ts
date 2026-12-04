import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { badId, idParam, reply, userId } from '@/features/schoolpay/http'

/** Counts a print; returns how many were made before. */
export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return badId(c)
  return reply(c, await database(c.env).schoolpayPaymentPrinted(userId(c), id))
}
