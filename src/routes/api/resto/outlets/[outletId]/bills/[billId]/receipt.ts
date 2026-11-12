import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { badId, ids, reply } from '@/features/resto/http'

/** The stored receipt snapshot, for printing and reprinting. */
export const GET: Handler<Env> = async c => {
  const p = ids(c, 'outletId', 'billId')
  return p ? reply(c, await database(c.env).restoReceipt(c.get('user').id, p.outletId, p.billId)) : badId(c)
}
