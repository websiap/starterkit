import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { badId, ids, reply } from '@/features/resto/http'

/** Bayar, body as settle: settles and sends the new lines in one transaction (prepaid when nothing was sent yet). A retry with the same key answers 200. */
export const POST: Handler<Env> = async c => {
  const p = ids(c, 'outletId', 'billId')
  if (!p) return badId(c)
  const input = await jsonInput(c)
  if (!input) return c.json({ error: 'Input tidak valid.' }, 400)
  const result = await database(c.env).restoPayOrder(c.get('user').id, p.outletId, p.billId, input)
  return reply(c, result, 'replayed' in result ? 200 : 201)
}
