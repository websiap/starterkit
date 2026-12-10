import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { badId, ids, reply } from '@/features/resto/http'

/** The caller's open shift at the outlet, or `{ recap: null }`. */
export const GET: Handler<Env> = async c => {
  const p = ids(c, 'outletId')
  return p ? reply(c, await database(c.env).restoCurrentShift(c.get('user').id, p.outletId)) : badId(c)
}
