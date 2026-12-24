import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { badId, ids, reply } from '@/features/resto/http'

/** Body `{ serviceBps?, taxBps?, rounding?, cashierDiscountPct? }`: the outlet's charges and the cashier's discount limit. */
export const PUT: Handler<Env> = async c => {
  const p = ids(c, 'outletId')
  if (!p) return badId(c)
  const input = await jsonInput(c)
  return input ? reply(c, await database(c.env).restoUpdateCharges(c.get('user').id, p.outletId, input)) : c.json({ error: 'Input tidak valid.' }, 400)
}
