import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { body, reply, userId } from '@/features/bimbel/http'

/** Automatic billing: on or off, the day, and when the next run is due (central admin). */
export const GET: Handler<Env> = async (c) => reply(c, await database(c.env).bimbelBillingGet(userId(c)))

/** `{ autoBilling, billingDay }`: saves and reschedules the alarm. */
export const PUT: Handler<Env> = async (c) => {
  const input = await body(c)
  if (input instanceof Response) return input
  return reply(c, await database(c.env).bimbelBillingSave(userId(c), input))
}
