import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { badId, body, ids, reply, userId } from '@/features/bimbel/http'

/** `{ invoices: [id] }`: `Kirim tagihan`, the exact amount to transfer for them. */
export const POST: Handler<Env> = async (c) => {
  const param = ids(c, 'id')
  if (!param) return badId(c)
  const input = await body(c)
  return input instanceof Response ? input : reply(c, await database(c.env).bimbelTransferSend(userId(c), param.id, input))
}
