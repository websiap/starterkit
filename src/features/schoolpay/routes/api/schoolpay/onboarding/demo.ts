import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { sessionToken } from '@/features/auth/http'
import { body, reply, userId } from '@/features/schoolpay/http'

/** `{ password }`: starts sample data on an empty school; the browser then runs the seed. */
export const POST: Handler<Env> = async (c) => {
  const input = await body(c)
  if (input instanceof Response) return input
  return reply(c, await database(c.env).schoolpayDemoStart(userId(c), sessionToken(c), input))
}
