import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { EXPORT_KINDS, type ExportKind } from '@/features/shopkit/exports'
import { notFound, tableDownload } from '@/features/shopkit/http'
import { exportPermissions } from '@/features/shopkit/permissions'
import { refuse } from '@/features/shopkit/staff-access'
import { database } from '@/server/db'

const DATE = /^\d{4}-\d{2}-\d{2}$/
const FILE_NAMES: Record<ExportKind, string> = { orders: 'order', products: 'produk-baru', prices: 'update-harga', stocks: 'update-stok', weights: 'update-berat', customers: 'pelanggan' }

/** A download: `?format=csv|xlsx`; orders also take the list's `tab` and a `from`/`to` period. */
export const GET: Handler<Env> = async (c) => {
  const kind = c.req.param('kind') as ExportKind
  if (!Object.hasOwn(EXPORT_KINDS, kind)) return notFound(c, 'Export')
  const refused = await refuse(c, ...exportPermissions(kind))
  if (refused) return refused
  const date = (key: string) => { const v = c.req.query(key) ?? ''; return DATE.test(v) ? v : '' }
  const db = database(c.env)
  const table = await db.shopkitExportTable(kind, new URL(c.req.url).origin, { tab: c.req.query('tab') ?? '', from: date('from'), to: date('to'), label: /^[1-9]\d{0,9}$/.test(c.req.query('label') ?? '') ? Number(c.req.query('label')) : null, preorder: c.req.query('preorder') === '1' })
  return tableDownload(c, table, `${FILE_NAMES[kind]}-${await db.shopkitToday()}`, EXPORT_KINDS[kind])
}
