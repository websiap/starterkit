import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { badId, body, ids, reply, userId } from '@/features/bimbel/http'

/** The owed sessions of an enrollment and what they would cost. */
export const GET: Handler<Env> = async (c) => {
  const param = ids(c, 'id')
  return param ? reply(c, await database(c.env).bimbelDebtOffer(userId(c), param.id)) : badId(c)
}

/** `{ way, debt, reason }`: bills or drops them, once the enrollment has ended. */
export const POST: Handler<Env> = async (c) => {
  const param = ids(c, 'id')
  if (!param) return badId(c)
  const input = await body(c)
  if (input instanceof Response) return input
  return reply(c, await database(c.env).bimbelDebtSettle(userId(c), param.id, input), 201)
}
