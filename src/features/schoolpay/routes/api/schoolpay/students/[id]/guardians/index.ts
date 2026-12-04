import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { badId, body, idParam, reply, userId } from '@/features/schoolpay/http'

/** Guardian accounts linked to the student. */
export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return badId(c)
  return reply(c, await database(c.env).schoolpayGuardianList(userId(c), id))
}

/** `{ phone, password }` (a new account, or the existing one with that number) or `{ userId }` → the linked accounts. */
export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return badId(c)
  const input = await body(c)
  if (input instanceof Response) return input
  return reply(c, await database(c.env).schoolpayGuardianAdd(userId(c), id, input), 201)
}
