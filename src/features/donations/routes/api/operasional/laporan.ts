import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { reportFilter } from '@/features/donations/reports'

// The campaign/global dashboard (PLAN phase 7): filters in the query, one scoped aggregate back. A CS's totals
// never include another CS's donations — the scope is applied in the Durable Object, not here.
export const GET: Handler<Env> = async (c) => {
  const parsed = reportFilter(c.req.query())
  if ('error' in parsed) return c.json({ error: parsed.error }, 400)
  const result = await database(c.env).donationsReport(c.get('user').id, parsed.filter)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json(result)
}
