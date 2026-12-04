import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { badId, body, idParam, reply, userId } from '@/features/schoolpay/http'

/** `{ name, active, sort }`. */
export const PUT: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return badId(c)
  const input = await body(c)
  if (input instanceof Response) return input
  return reply(c, await database(c.env).schoolpayScholarshipCategoryUpdate(userId(c), id, input))
}

/** Only a category no scholarship uses. */
export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return badId(c)
  return reply(c, await database(c.env).schoolpayScholarshipCategoryDelete(userId(c), id))
}
