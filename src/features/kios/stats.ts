// Counting views and clicks, and reading the statistics (SPEC 13). Runs only inside the Durable Object.
import { mailEnabled } from '@/features/mail/server'
import { getSetting } from '@/features/settings/server'
import { blockName, type BlockType } from './contract'
import { creatorEmails } from './emails'
import { mailTrouble, unsentMail } from './mail-state'
import { shopState } from './payments'
import type { BlockStat, Home, ProductStat, StatDay, StatHit, StatKind, StatPeriod, Stats } from './stat'
import { addDays, dayOf, dayStart } from './time'

// What a hit may point at, so a made-up id never adds a row.
const EXISTS: Record<StatKind, string> = {
  page: 'SELECT 1 FROM kios_pages WHERE id = ? AND visible = 1',
  product: 'SELECT 1 FROM kios_products WHERE id = ? AND deleted_at IS NULL',
  block: 'SELECT 1 FROM kios_blocks WHERE id = ? AND visible = 1',
}

/** Adds one view or click to today's count in the store's time zone. Answers the rows written (0: nothing to count). */
export function recordHit(sql: SqlStorage, { kind, target }: StatHit, now = Date.now()): number {
  if (!sql.exec(EXISTS[kind], target).toArray().length) return 0
  return sql.exec(`INSERT INTO kios_stats_daily (day, kind, target, count) VALUES (?, ?, ?, 1)
    ON CONFLICT (day, kind, target) DO UPDATE SET count = count + 1`, dayOf(now, getSetting(sql, 'kios.timezone')), kind, target).rowsWritten
}

type Sale = { product_id: number; orders: number; sold: number; amount: number }
/** Paid orders by product, by the day they were paid. An order holds one product. */
const salesOf = (sql: SqlStorage, from: number, to: number) => sql.exec<Sale>(`SELECT i.product_id, count(*) AS orders, sum(i.quantity) AS sold, sum(o.total) AS amount
  FROM kios_orders o JOIN kios_order_items i ON i.order_id = o.id WHERE o.status = 'paid' AND o.paid_at >= ? AND o.paid_at < ? GROUP BY i.product_id`, from, to).toArray()

/** The last `period` days, today included; of one block (and its product) with `blockId`. Null: no such block. */
export function readStats(sql: SqlStorage, period: StatPeriod, blockId: number | null, now = Date.now()): Stats | null {
  const zone = getSetting(sql, 'kios.timezone')
  const today = dayOf(now, zone)
  const from = addDays(today, 1 - period)

  const blocks = new Map(sql.exec<{ id: number; type: BlockType; data: string; product_id: number | null; title: string | null }>(
    `SELECT b.id, b.type, b.data, b.product_id, p.title FROM kios_blocks b LEFT JOIN kios_products p ON p.id = b.product_id`).toArray()
    .map((b) => [b.id, { id: b.id, type: b.type, productId: b.product_id, name: blockName(b.type, JSON.parse(b.data), b.title) }]))
  const only = blockId === null ? null : blocks.get(blockId)
  if (only === undefined) return null

  const days = new Map<string, StatDay>(Array.from({ length: period }, (_, i) => addDays(from, i)).map((day) => [day, { day, views: 0, clicks: 0 }]))
  const clicks = new Map<number, number>()
  const views = new Map<number, number>()
  for (const r of sql.exec<{ day: string; kind: StatKind; target: number; count: number }>('SELECT day, kind, target, count FROM kios_stats_daily WHERE day BETWEEN ? AND ?', from, today)) {
    if (only && !(r.kind === 'block' ? r.target === only.id : r.kind === 'product' && r.target === only.productId)) continue
    days.get(r.day)![r.kind === 'block' ? 'clicks' : 'views'] += r.count
    if (r.kind === 'page') continue
    const counts = r.kind === 'block' ? clicks : views
    counts.set(r.target, (counts.get(r.target) ?? 0) + r.count)
  }

  const sales = new Map(salesOf(sql, dayStart(from, zone), dayStart(addDays(today, 1), zone)).filter((s) => !only || s.product_id === only.productId).map((s) => [s.product_id, s]))
  // Deleted products stay listed while the period holds a view or a sale of theirs.
  const products: ProductStat[] = sql.exec<{ id: number; title: string; deleted: number }>('SELECT id, title, deleted_at IS NOT NULL AS deleted FROM kios_products').toArray()
    .filter((p) => (only ? p.id === only.productId : !p.deleted || views.has(p.id) || sales.has(p.id)))
    .map((p) => {
      const sale = sales.get(p.id)
      return { id: p.id, title: p.title, deleted: p.deleted === 1, views: views.get(p.id) ?? 0, orders: sale?.orders ?? 0, sold: sale?.sold ?? 0, amount: sale?.amount ?? 0 }
    })
    .sort((a, b) => b.amount - a.amount || b.views - a.views || a.title.localeCompare(b.title))

  const list = [...days.values()]
  const sum = <T>(rows: T[], value: (row: T) => number) => rows.reduce((n, row) => n + value(row), 0)
  const clicked: BlockStat[] = [...clicks].flatMap(([id, n]) => {
    const block = blocks.get(id)
    return block ? [{ id, type: block.type, name: block.name, clicks: n }] : []
  }).sort((a, b) => b.clicks - a.clicks || a.id - b.id)
  return {
    days: list,
    totals: {
      views: sum(list, (d) => d.views), clicks: sum(list, (d) => d.clicks),
      orders: sum(products, (p) => p.orders), sold: sum(products, (p) => p.sold), revenue: sum(products, (p) => p.amount),
    },
    blocks: only ? [] : clicked,
    deletedClicks: only ? 0 : sum([...clicks], ([id, n]) => (blocks.has(id) ? 0 : n)),
    products,
    block: only && { id: only.id, type: only.type, name: only.name },
  }
}

/** Beranda: the totals, the transfers waiting for the creator, the setup checklist, and what is wrong with email. */
export function readHome(sql: SqlStorage, period: StatPeriod, now = Date.now()): Home {
  const shop = shopState(sql)
  return {
    totals: readStats(sql, period, null, now)!.totals,
    waiting: sql.exec<{ n: number }>(`SELECT count(*) AS n FROM kios_orders WHERE status = 'reported'`).one().n,
    mail: mailTrouble(sql, now), unsent: unsentMail(sql), notices: creatorEmails(sql).length > 0,
    setup: {
      mail: mailEnabled(sql), payment: shop.transfer || shop.online,
      product: sql.exec('SELECT 1 FROM kios_products WHERE deleted_at IS NULL LIMIT 1').toArray().length > 0,
    },
  }
}
