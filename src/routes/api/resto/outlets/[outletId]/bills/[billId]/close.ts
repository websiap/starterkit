import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { badId, ids, reply } from '@/features/resto/http'

/** Empty body: closes a settled bill whose lines are all delivered. */
export const POST: Handler<Env> = async c => {
  const p = ids(c, 'outletId', 'billId')
  if (!p) return badId(c)
  const input = await jsonInput(c)
  return input ? reply(c, await database(c.env).restoCloseBill(c.get('user').id, p.outletId, p.billId, input)) : c.json({ error: 'Input tidak valid.' }, 400)
}
