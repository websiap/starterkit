import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { badId, ids, reply } from '@/features/resto/http'

/** `?from=YYYY-MM-DD&to=YYYY-MM-DD[&shiftId=][&cashierId=]`: sales of one outlet with its settled bills and paid voids. Supervisors and company admins. */
export const GET: Handler<Env> = async c => {
  const p = ids(c, 'outletId')
  return p ? reply(c, await database(c.env).restoOutletReport(c.get('user').id, p.outletId, { from: c.req.query('from'), to: c.req.query('to'), shiftId: c.req.query('shiftId'), cashierId: c.req.query('cashierId') })) : badId(c)
}
