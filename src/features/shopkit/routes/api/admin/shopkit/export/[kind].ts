import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { EXPORT_KINDS, type ExportKind } from '@/features/shopkit/exports'
import { notFound } from '@/features/shopkit/http'
import { exportPermissions } from '@/features/shopkit/permissions'
import { refuse } from '@/features/shopkit/staff-access'
import { toCsv, toXlsx } from '@/features/shopkit/table-file'
import { database } from '@/server/db'

const DATE = /^\d{4}-\d{2}-\d{2}$/
const FILE_NAMES: Record<ExportKind, string> = { orders: 'order', products: 'produk-baru', prices: 'update-harga', stocks: 'update-stok', weights: 'update-berat', customers: 'pelanggan' }

/** A download: `?format=csv|xlsx`; orders also take the list's `tab` and a `from`/`to` period. */
export const GET: Handler<Env> = async (c) => {
  const kind = c.req.param('kind') as ExportKind
  if (!Object.hasOwn(EXPORT_KINDS, kind)) return notFound(c, 'Export')
  const refused = await refuse(c, ...exportPermissions(kind))
  if (refused) return refused
  const format = c.req.query('format') === 'xlsx' ? 'xlsx' : 'csv'
  const date = (key: string) => { const v = c.req.query(key) ?? ''; return DATE.test(v) ? v : '' }
  const db = database(c.env)
  const table = await db.shopkitExportTable(kind, new URL(c.req.url).origin, { tab: c.req.query('tab') ?? '', from: date('from'), to: date('to'), label: /^[1-9]\d{0,9}$/.test(c.req.query('label') ?? '') ? Number(c.req.query('label')) : null, preorder: c.req.query('preorder') === '1' })
  const name = `${FILE_NAMES[kind]}-${await db.shopkitToday()}.${format}`
  const headers = { 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store' }
  return format === 'xlsx'
    ? new Response(toXlsx(table, EXPORT_KINDS[kind]), { headers: { ...headers, 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' } })
    : new Response(toCsv(table), { headers: { ...headers, 'Content-Type': 'text/csv; charset=utf-8' } })
}
