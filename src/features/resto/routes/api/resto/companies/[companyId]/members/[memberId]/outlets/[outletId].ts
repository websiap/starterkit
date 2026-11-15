import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { badId, ids, reply } from '@/features/resto/http'

/** Body `{ role }`: one operational role for this member at this outlet (replaces any previous one). */
export const PUT: Handler<Env> = async c => {
  const p = ids(c, 'companyId', 'memberId', 'outletId')
  if (!p) return badId(c)
  const input = await jsonInput(c)
  return input ? reply(c, await database(c.env).restoSetStaffRole(c.get('user').id, p.companyId, p.memberId, p.outletId, input)) : c.json({ error: 'Input tidak valid.' }, 400)
}

export const DELETE: Handler<Env> = async c => {
  const p = ids(c, 'companyId', 'memberId', 'outletId')
  return p ? reply(c, await database(c.env).restoSetStaffRole(c.get('user').id, p.companyId, p.memberId, p.outletId, null)) : badId(c)
}
