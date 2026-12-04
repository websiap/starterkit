import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { body, reply, userId } from '@/features/schoolpay/http'

/** `{ studentId, type: 'deposit' | 'withdrawal', amount, methodId, date?, note? }` → the entry. */
export const POST: Handler<Env> = async (c) => {
  const input = await body(c)
  if (input instanceof Response) return input
  return reply(c, await database(c.env).schoolpaySavingsCreate(userId(c), input), 201)
}
