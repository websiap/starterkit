import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { badId, body, ids, reply, userId } from '@/features/bimbel/http'

/** `{ paidOn, verify }`: records the transfer of a request; `verify` receives it at once. */
export const POST: Handler<Env> = async (c) => {
  const param = ids(c, 'id')
  if (!param) return badId(c)
  const input = await body(c)
  return input instanceof Response ? input : reply(c, await database(c.env).bimbelTransferRecord(userId(c), param.id, input), 201)
}
