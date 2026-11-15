import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { badId, ids, reply } from '@/features/resto/http'

/** `?limit=&before=`: the outlet's audit trail, newest first. Supervisors and company admins. */
export const GET: Handler<Env> = async c => {
  const p = ids(c, 'outletId')
  return p ? reply(c, await database(c.env).restoOutletAudit(c.get('user').id, p.outletId, { limit: c.req.query('limit'), before: c.req.query('before') })) : badId(c)
}
