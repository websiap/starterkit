import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { parseLedgerFilter, parsePeriod } from '@/features/ledger/contract'

/**
 * `?from=&to=&account=1,2&contact=5&source=invoice,bill`: the general ledger of the period, of every account with
 * something or of the chosen ones, limited to a contact and to source types when asked.
 */
export const GET: Handler<Env> = async (c) => {
  const search = new URL(c.req.url).searchParams
  const period = parsePeriod(search)
  if ('error' in period) return c.json(period, 400)
  const filter = parseLedgerFilter(search)
  if ('error' in filter) return c.json(filter, 400)
  return c.json(await database(c.env).ledgerGeneralLedger(period, filter))
}
