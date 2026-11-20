import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { parsePeriod } from '@/features/ledger/contract'

/** `?from=&to=`: per inventory item, the balance before the period, what came in and went out, and the balance after. */
export const GET: Handler<Env> = async (c) => {
  const period = parsePeriod(new URL(c.req.url).searchParams)
  if ('error' in period) return c.json(period, 400)
  return c.json(await database(c.env).inventoryStockSummary(period.from, period.to))
}
