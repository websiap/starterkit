import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { body, reply, userId } from '@/features/bimbel/http'

/** `{ amount }` from the bank statement: the open request that asks for exactly that, or null. */
export const POST: Handler<Env> = async (c) => {
  const input = await body(c)
  return input instanceof Response ? input : reply(c, await database(c.env).bimbelTransferFind(userId(c), input))
}
