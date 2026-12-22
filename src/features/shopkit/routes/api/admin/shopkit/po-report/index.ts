import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { poAnswer, tableDownload } from '@/features/shopkit/http'
import { can } from '@/features/shopkit/permissions'
import { parsePoReport } from '@/features/shopkit/po-report'
import { accessOf, refuse } from '@/features/shopkit/staff-access'
import { database } from '@/server/db'

/** Finished PO List periods compared: `from`, `to` (store dates the list closed on), `group`, `product`. With `?format=csv|xlsx`, a file. */
export const GET: Handler<Env> = async (c) => {
  const db = database(c.env)
  const query = parsePoReport(new URL(c.req.url).searchParams, await db.shopkitToday())
  if (!query) return c.json({ error: 'Filter laporan tidak valid.' }, 400)
  const costs = can(await accessOf(c), 'product.cost')
  if (!c.req.query('format')) return poAnswer(c, await db.shopkitPoReport(query, costs))
  const refused = await refuse(c, 'data.export')
  if (refused) return refused
  const result = await db.shopkitPoReportTable(query, costs)
  return 'error' in result ? poAnswer(c, result) : tableDownload(c, result.table, `laporan-po-${query.from}-${query.to}`, 'Laporan PO')
}
