import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { parsePeriod } from '@/features/ledger/contract'

/** `?from=&to=`: every source posted in the period with its entries. */
export const GET: Handler<Env> = async (c) => {
  const period = parsePeriod(new URL(c.req.url).searchParams)
  if ('error' in period) return c.json(period, 400)
  return c.json(await database(c.env).ledgerJournalReport(period))
}
