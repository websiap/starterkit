import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { badId, body, idParam, reply, userId } from '@/features/schoolpay/http'

export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return badId(c)
  const input = await body(c)
  if (input instanceof Response) return input
  return reply(c, await database(c.env).schoolpayClassUpdate(userId(c), id, input))
}

export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return badId(c)
  return reply(c, await database(c.env).schoolpayClassDelete(userId(c), id))
}
