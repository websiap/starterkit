import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { parsePeriod } from '@/features/ledger/contract'
import { reply } from '@/features/ledger/http'

/** `?from=&to=`: Pembelian per pemasok, before PPN and after the document discount, less credits, by document date. */
export const GET: Handler<Env> = async (c) => {
  const period = parsePeriod(new URL(c.req.url).searchParams)
  if ('error' in period) return c.json(period, 400)
  return reply(c, await database(c.env).reportsAnalysisByContact('purchases', period))
}
