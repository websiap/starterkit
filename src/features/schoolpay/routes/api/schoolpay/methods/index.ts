import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { body, reply, userId } from '@/features/schoolpay/http'

export const GET: Handler<Env> = async (c) => reply(c, await database(c.env).schoolpayMethodList(userId(c)))

/** `{ name, kind: 'cash' | 'transfer', sort? }`. */
export const POST: Handler<Env> = async (c) => {
  const input = await body(c)
  if (input instanceof Response) return input
  return reply(c, await database(c.env).schoolpayMethodCreate(userId(c), input), 201)
}
