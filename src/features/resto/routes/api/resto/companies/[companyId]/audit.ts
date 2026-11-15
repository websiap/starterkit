import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { badId, ids, reply } from '@/features/resto/http'

/** `?limit=&before=&outletId=`: the company's audit trail, newest first. Company admins only. */
export const GET: Handler<Env> = async c => {
  const p = ids(c, 'companyId')
  return p ? reply(c, await database(c.env).restoCompanyAudit(c.get('user').id, p.companyId, { limit: c.req.query('limit'), before: c.req.query('before'), outletId: c.req.query('outletId') })) : badId(c)
}
