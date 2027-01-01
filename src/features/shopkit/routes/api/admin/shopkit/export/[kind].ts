import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { EXPORT_KINDS, EXPORT_PAGE_SIZE, type ExportKind } from '@/features/shopkit/exports'
import { notFound, tableDownload } from '@/features/shopkit/http'
import { can, exportPermissions } from '@/features/shopkit/permissions'
import { accessOf, refuse } from '@/features/shopkit/staff-access'
import type { Cell } from '@/features/shopkit/table-file'
import { database } from '@/server/db'

const DATE = /^\d{4}-\d{2}-\d{2}$/
const FILE_NAMES: Record<ExportKind, string> = {
  orders: 'order', products: 'produk-baru', prices: 'update-harga', stocks: 'update-stok', weights: 'update-berat', customers: 'pelanggan',
  points: 'poin', redemptions: 'penukaran-hadiah',
  affiliate_transactions: 'transaksi-afiliasi', affiliate_payouts: 'pencairan-afiliasi',
}
const MAX_EXPORT_ROWS = 50_000

/** A download: `?format=csv|xlsx`; orders also take the list's `tab` and a `from`/`to` period. */
export const GET: Handler<Env> = async (c) => {
  const kind = c.req.param('kind') as ExportKind
  if (!Object.hasOwn(EXPORT_KINDS, kind)) return notFound(c, 'Export')
  const refused = await refuse(c, ...exportPermissions(kind))
  if (refused) return refused
  const db = database(c.env)
  if (kind === 'points' || kind === 'redemptions') {
    const [on, use] = await Promise.all([db.shopkitPointsEnabled(), db.shopkitPointsUse()])
    if (kind === 'points' && !on) return notFound(c, 'Poin')
    if (kind === 'redemptions' && !(on && use !== 'balance') && !await db.shopkitHasOpenRedemption()) return notFound(c, 'Penukaran Hadiah')
    const fullBank = kind === 'redemptions' ? can(await accessOf(c), 'point.redeem') : false
    let header: string[] = []
    const rows: Cell[][] = []
    let afterId: number | null = 0
    while (afterId !== null && rows.length < MAX_EXPORT_ROWS) {
      const page: { header: string[]; rows: Cell[][]; nextAfterId: number | null } = kind === 'points'
        ? await db.shopkitExportPointsPage(afterId, EXPORT_PAGE_SIZE)
        : await db.shopkitExportRedemptionsPage(afterId, EXPORT_PAGE_SIZE, fullBank)
      header = page.header
      rows.push(...page.rows)
      afterId = page.nextAfterId
    }
    return tableDownload(c, { header, rows }, `${FILE_NAMES[kind]}-${await db.shopkitToday()}`, EXPORT_KINDS[kind])
  }
  if (kind === 'affiliate_transactions' || kind === 'affiliate_payouts') {
    if (!await db.shopkitAffiliateEnabled() && !await db.shopkitHasAnyAffiliate()) return notFound(c, EXPORT_KINDS[kind])
    const fullBank = kind === 'affiliate_payouts' ? can(await accessOf(c), 'affiliate.payout') : false
    let header: string[] = []
    const rows: Cell[][] = []
    let afterId: number | null = 0
    while (afterId !== null && rows.length < MAX_EXPORT_ROWS) {
      const page: { header: string[]; rows: Cell[][]; nextAfterId: number | null } = kind === 'affiliate_transactions'
        ? await db.shopkitExportAffiliateTransactionsPage(afterId, EXPORT_PAGE_SIZE)
        : await db.shopkitExportAffiliatePayoutsPage(afterId, EXPORT_PAGE_SIZE, fullBank)
      header = page.header
      rows.push(...page.rows)
      afterId = page.nextAfterId
    }
    return tableDownload(c, { header, rows }, `${FILE_NAMES[kind]}-${await db.shopkitToday()}`, EXPORT_KINDS[kind])
  }
  const date = (key: string) => { const v = c.req.query(key) ?? ''; return DATE.test(v) ? v : '' }
  const table = await db.shopkitExportTable(kind, new URL(c.req.url).origin, { tab: c.req.query('tab') ?? '', from: date('from'), to: date('to'), label: /^[1-9]\d{0,9}$/.test(c.req.query('label') ?? '') ? Number(c.req.query('label')) : null, preorder: c.req.query('preorder') === '1' })
  return tableDownload(c, table, `${FILE_NAMES[kind]}-${await db.shopkitToday()}`, EXPORT_KINDS[kind])
}
