import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { body, reply, userId } from '@/features/schoolpay/http'

/** `{ moves, students }`: whole classes (less the excepted) and single students move to a class next year or graduate; see `promoteClasses`. */
export const POST: Handler<Env> = async (c) => {
  const input = await body(c)
  if (input instanceof Response) return input
  return reply(c, await database(c.env).schoolpayPromoteClasses(userId(c), input))
}
