import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { badId, ids, reply } from '@/features/resto/http'

/** Body `{ key, payments: [{ method, amount, reference? }], cashTendered? }`. A retry with the same key returns the original with 200 instead of 201. */
export const POST: Handler<Env> = async c => {
  const p = ids(c, 'outletId', 'billId')
  if (!p) return badId(c)
  const input = await jsonInput(c)
  if (!input) return c.json({ error: 'Input tidak valid.' }, 400)
  const result = await database(c.env).restoSettleBill(c.get('user').id, p.outletId, p.billId, input)
  return reply(c, result, 'replayed' in result ? 200 : 201)
}
