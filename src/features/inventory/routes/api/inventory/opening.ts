import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { reply } from '@/features/ledger/http'
import { parseOpeningSave } from '@/features/inventory/contract'

/**
 * `{ version, balances, stock }`: the opening balance screen's save. `balances` are the ledger's opening lines and
 * `stock` the opening stock (null leaves that part as it is); both are saved, or neither.
 */
export const PUT: Handler<Env> = async (c) => {
  const input = parseOpeningSave(await jsonInput(c))
  if ('error' in input) return c.json(input, 400)
  return reply(c, await database(c.env).inventorySaveOpening(c.get('user').id, input))
}
