import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { badId, ids, reply } from '@/features/resto/http'

/** Body `{ kind: 'PERCENT' | 'AMOUNT', value, reason }`: the bill's discount, replacing any it had. */
export const PUT: Handler<Env> = async c => {
  const p = ids(c, 'outletId', 'billId')
  if (!p) return badId(c)
  const input = await jsonInput(c)
  return input ? reply(c, await database(c.env).restoSetDiscount(c.get('user').id, p.outletId, p.billId, input)) : c.json({ error: 'Input tidak valid.' }, 400)
}

export const DELETE: Handler<Env> = async c => {
  const p = ids(c, 'outletId', 'billId')
  return p ? reply(c, await database(c.env).restoRemoveDiscount(c.get('user').id, p.outletId, p.billId)) : badId(c)
}
