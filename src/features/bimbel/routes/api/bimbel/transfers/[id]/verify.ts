import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { badId, ids, reply, userId } from '@/features/bimbel/http'

/** Receives a waiting transfer: the receipt, its allocations and the cash entries. */
export const POST: Handler<Env> = async (c) => {
  const param = ids(c, 'id')
  return param ? reply(c, await database(c.env).bimbelTransferVerify(userId(c), param.id)) : badId(c)
}
