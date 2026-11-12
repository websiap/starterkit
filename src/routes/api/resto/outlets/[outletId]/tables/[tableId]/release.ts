import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { badId, ids, reply } from '@/features/resto/http'

/** Empty body: closes every bill at the table, or changes nothing and answers 409 with what remains. */
export const POST: Handler<Env> = async c => {
  const p = ids(c, 'outletId', 'tableId')
  if (!p) return badId(c)
  const input = await jsonInput(c)
  return input ? reply(c, await database(c.env).restoReleaseTable(c.get('user').id, p.outletId, p.tableId, input)) : c.json({ error: 'Input tidak valid.' }, 400)
}
