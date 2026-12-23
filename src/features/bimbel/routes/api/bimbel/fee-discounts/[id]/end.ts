import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { badId, ids, reply, userId } from '@/features/bimbel/http'

/** `Akhiri`: this month is the last one of a discount on a fee. */
export const POST: Handler<Env> = async (c) => {
  const param = ids(c, 'id')
  return param ? reply(c, await database(c.env).bimbelDiscountEnd(userId(c), param.id)) : badId(c)
}
