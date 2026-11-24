import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { badId, ids, reply, userId } from '@/features/bimbel/http'

/** Every receipt of the bill (payment detail), voided ones included. */
export const GET: Handler<Env> = async (c) => {
  const param = ids(c, 'id')
  return param ? reply(c, await database(c.env).bimbelBillReceipts(userId(c), param.id)) : badId(c)
}
