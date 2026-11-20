import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { reply } from '@/features/ledger/http'
import { parseInventoryAccounts } from '@/features/inventory/contract'

/** The adjustment account and its fallback (admin only, by path). */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).inventoryAccounts())

/** `{ adjustmentAccountId }` (null clears it): chooses the account. */
export const PUT: Handler<Env> = async (c) => {
  const input = parseInventoryAccounts(await jsonInput(c))
  if ('error' in input) return c.json(input, 400)
  return reply(c, await database(c.env).inventorySaveAccounts(input))
}
