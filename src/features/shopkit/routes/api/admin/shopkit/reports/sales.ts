import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseReportQuery } from '@/features/shopkit/report'
import { can } from '@/features/shopkit/permissions'
import { accessOf, NO_ACCESS } from '@/features/shopkit/staff-access'
import { database } from '@/server/db'

/** Laporan Penjualan: `from`, `to` (store dates), `data`, `payment`, `shipping`, `method`, `product`. */
export const GET: Handler<Env> = async (c) => {
  const db = database(c.env)
  const query = parseReportQuery(new URL(c.req.url).searchParams, await db.shopkitToday())
  if (!query) return c.json({ error: 'Periode atau filter laporan tidak valid. Periode paling panjang 366 hari.' }, 400)
  const costs = can(await accessOf(c), 'product.cost')
  if (query.data === 'profit' && !costs) return c.json({ error: NO_ACCESS }, 403)
  const report = await db.shopkitSalesReport(query)
  return c.json(costs ? report : { ...report, totals: { ...report.totals, profit: 0 } })
}
