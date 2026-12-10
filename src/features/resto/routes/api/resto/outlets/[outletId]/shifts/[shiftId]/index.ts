import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { badId, ids, reply } from '@/features/resto/http'

/** One shift's recap, for its owner or a supervisor or company admin of the outlet. */
export const GET: Handler<Env> = async c => {
  const p = ids(c, 'outletId', 'shiftId')
  return p ? reply(c, await database(c.env).restoShift(c.get('user').id, p.outletId, p.shiftId)) : badId(c)
}
