import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { reply } from '@/features/ledger/http'
import { parseStatementQuery } from '../../../contract'

/** `?from=&to=&compare=none|previous|last_year`: Arus kas of the period, indirect method (no monthly mode: it counts as none). */
export const GET: Handler<Env> = async (c) => {
  const query = parseStatementQuery(new URL(c.req.url).searchParams)
  if ('error' in query) return c.json(query, 400)
  return reply(c, await database(c.env).reportsCashFlow(query))
}
