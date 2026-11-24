import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { badId, ids, reply, userId } from '@/features/bimbel/http'

/** Marks the receipt as sent by WhatsApp (`sent_at`). */
export const POST: Handler<Env> = async (c) => {
  const param = ids(c, 'id')
  return param ? reply(c, await database(c.env).bimbelReceiptSent(userId(c), param.id)) : badId(c)
}
