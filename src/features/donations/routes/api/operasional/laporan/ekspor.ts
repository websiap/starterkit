import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { EXPORT_PAGE_LIMIT } from '@/features/donations/reports'
import { reportFilter } from '@/features/donations/reports'

// One page of the XLSX export (PLAN phase 7 item 4), under the same query filters and row scope as the report. The
// browser writes the file, so nothing is stored here; `total` tells it when it has read every row.
export const GET: Handler<Env> = async (c) => {
  const parsed = reportFilter(c.req.query())
  if ('error' in parsed) return c.json({ error: parsed.error }, 400)
  const offset = Number(c.req.query('offset') ?? 0)
  const limit = Number(c.req.query('limit') ?? EXPORT_PAGE_LIMIT)
  const result = await database(c.env).donationsReportExport(c.get('user').id, parsed.filter, offset, limit)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json(result)
}
