import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { NOT_SET_UP } from '@/features/ledger/contract'
import { reply } from '@/features/ledger/http'
import { parseOpeningStock } from '@/features/inventory/contract'

/** Each item's opening quantity and value, the books start date, and the version of the opening journal to save under. */
export const GET: Handler<Env> = async (c) => {
  const stock = await database(c.env).inventoryOpeningStock()
  return stock ? c.json(stock) : c.json({ error: NOT_SET_UP.error }, 409)
}

/** `{ version, lines: [{ itemId, quantity, value }] }`: replaces the opening stock and posts the opening journal again. */
export const PUT: Handler<Env> = async (c) => {
  const input = parseOpeningStock(await jsonInput(c))
  if ('error' in input) return c.json(input, 400)
  return reply(c, await database(c.env).inventorySaveOpeningStock(c.get('user').id, input))
}
