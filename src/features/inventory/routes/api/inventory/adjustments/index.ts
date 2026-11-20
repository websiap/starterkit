import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { parseAdjustment } from '@/features/inventory/contract'
import { reply } from '@/features/ledger/http'

/** Stock adjustments: `?q=&kind=&sort=&page=&size=`. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).inventoryAdjustments(new URL(c.req.url).search))

export const POST: Handler<Env> = async (c) => {
  const input = parseAdjustment(await jsonInput(c))
  if ('error' in input) return c.json(input, 400)
  return reply(c, await database(c.env).inventorySaveAdjustment(c.get('user').id, input), 201)
}
