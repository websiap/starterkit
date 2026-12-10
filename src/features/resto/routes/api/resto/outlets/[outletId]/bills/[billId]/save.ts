import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { badId, ids, reply } from '@/features/resto/http'

/** Simpan: the bill becomes postpaid and its new lines go to the kitchen. */
export const POST: Handler<Env> = async c => {
  const p = ids(c, 'outletId', 'billId')
  if (!p) return badId(c)
  const input = await jsonInput(c)
  return input ? reply(c, await database(c.env).restoSaveOrder(c.get('user').id, p.outletId, p.billId, input)) : c.json({ error: 'Input tidak valid.' }, 400)
}
