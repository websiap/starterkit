import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { badId, body, ids, reply, userId } from '@/features/bimbel/http'

export const PUT: Handler<Env> = async (c) => {
  const param = ids(c, 'id')
  if (!param) return badId(c)
  const input = await body(c)
  if (input instanceof Response) return input
  return reply(c, await database(c.env).bimbelCashUpdate(userId(c), param.id, input))
}

/** Voids a manual entry (it stays listed, struck through, out of the totals): `{ reason? }`. */
export const DELETE: Handler<Env> = async (c) => {
  const param = ids(c, 'id')
  if (!param) return badId(c)
  const input = await c.req.json().catch(() => ({}))
  return reply(c, await database(c.env).bimbelCashVoid(userId(c), param.id, input))
}
