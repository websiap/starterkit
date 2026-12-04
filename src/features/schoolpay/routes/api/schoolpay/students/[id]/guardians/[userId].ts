import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { badId, idParam, reply, userId } from '@/features/schoolpay/http'

/** Unlinks the account; it stays. */
export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return badId(c)
  const memberId = idParam(c, 'userId')
  if (memberId === null) return badId(c)
  return reply(c, await database(c.env).schoolpayGuardianRemove(userId(c), id, memberId))
}
