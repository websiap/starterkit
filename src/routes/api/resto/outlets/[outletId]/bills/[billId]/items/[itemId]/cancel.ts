import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { badId, ids, reply } from '@/features/resto/http'

/** Body `{ reason? }`: cancels a line that is still ADDED. */
export const POST: Handler<Env> = async c => {
  const p = ids(c, 'outletId', 'billId', 'itemId')
  if (!p) return badId(c)
  const input = await jsonInput(c)
  return input ? reply(c, await database(c.env).restoCancelItem(c.get('user').id, p.outletId, p.billId, p.itemId, input)) : c.json({ error: 'Input tidak valid.' }, 400)
}
