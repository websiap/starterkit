import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { badId, ids, reply } from '@/features/resto/http'

/** `?from=&to=&before=[&shiftId=][&cashierId=]`: the next page of the outlet report's settled bills. Supervisors and company admins. */
export const GET: Handler<Env> = async c => {
  const p = ids(c, 'outletId')
  return p ? reply(c, await database(c.env).restoOutletTransactions(c.get('user').id, p.outletId, { from: c.req.query('from'), to: c.req.query('to'), shiftId: c.req.query('shiftId'), cashierId: c.req.query('cashierId'), before: c.req.query('before') })) : badId(c)
}
