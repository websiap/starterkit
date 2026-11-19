import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { parsePeriod } from '@/features/ledger/contract'

/** `?from=&to=&zero=1`: the trial balance of the period (`zero` keeps accounts with nothing). */
export const GET: Handler<Env> = async (c) => {
  const search = new URL(c.req.url).searchParams
  const period = parsePeriod(search)
  if ('error' in period) return c.json(period, 400)
  return c.json(await database(c.env).ledgerTrialBalance(period, search.get('zero') === '1'))
}
