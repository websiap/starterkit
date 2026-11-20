import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { reply } from '@/features/ledger/http'
import { parseStatementQuery } from '../../../contract'

/** `?from=&to=&compare=…&hide=1`: Neraca at the period's end date (`from` only sets what "previous period" means). */
export const GET: Handler<Env> = async (c) => {
  const query = parseStatementQuery(new URL(c.req.url).searchParams)
  if ('error' in query) return c.json(query, 400)
  return reply(c, await database(c.env).reportsBalanceSheet(query))
}
