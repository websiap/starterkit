import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { readOrderFilter } from '@/features/kios/order'

/** The orders the list's filters show, as CSV (TC-25). */
export const GET: Handler<Env> = async (c) => {
  const csv = await database(c.env).kiosExportOrders(readOrderFilter(new URL(c.req.url).searchParams))
  return c.body('\uFEFF' + csv, 200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="pesanan.csv"' })
}
