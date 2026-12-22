import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { poAnswer, tableDownload } from '@/features/shopkit/http'
import { can } from '@/features/shopkit/permissions'
import { accessOf, refuse } from '@/features/shopkit/staff-access'
import { database } from '@/server/db'

/** One period's report. With `?format=csv|xlsx`, a file. */
export const GET: Handler<Env> = async (c) => {
  const db = database(c.env), code = c.req.param('code') ?? ''
  const costs = can(await accessOf(c), 'product.cost')
  if (!c.req.query('format')) return poAnswer(c, await db.shopkitPoPeriodReport(code, costs))
  const refused = await refuse(c, 'data.export')
  if (refused) return refused
  const result = await db.shopkitPoReportTable(code, costs)
  return 'error' in result ? poAnswer(c, result) : tableDownload(c, result.table, `laporan-${code}`, 'Laporan PO')
}
