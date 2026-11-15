import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { badId, ids, reply } from '@/features/resto/http'

/** `?from=YYYY-MM-DD&to=YYYY-MM-DD[&outletId=]`: consolidated sales with a breakdown per outlet. Company admins only. */
export const GET: Handler<Env> = async c => {
  const p = ids(c, 'companyId')
  return p ? reply(c, await database(c.env).restoCompanyReport(c.get('user').id, p.companyId, { from: c.req.query('from'), to: c.req.query('to'), outletId: c.req.query('outletId') })) : badId(c)
}
