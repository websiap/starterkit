import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { badId, ids, reply } from '@/features/resto/http'

/** Empty body: sends every new line of the bill (kitchen lines to their station, skip-kitchen lines to ready). */
export const POST: Handler<Env> = async c => {
  const p = ids(c, 'outletId', 'billId')
  if (!p) return badId(c)
  const input = await jsonInput(c)
  return input ? reply(c, await database(c.env).restoSubmitBill(c.get('user').id, p.outletId, p.billId, input)) : c.json({ error: 'Input tidak valid.' }, 400)
}
