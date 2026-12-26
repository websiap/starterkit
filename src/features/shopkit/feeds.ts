// Apps > Google Merchant: its settings, and the feed itself, kept in memory for an hour and until a write that can change
// it (cache.ts). Runs only inside the Durable Object.
import { validateSetting } from '@/features/settings/contract'
import { registry } from '@/features/settings/registry'
import { getSetting, putSetting } from '@/features/settings/server'
import { discoveryCacheOf, storefrontCacheOf } from './cache'
import type { FieldErrors } from './contract'
import { FEED_DESCRIPTION, FEED_LIMIT, feedItems, feedXml, leftOut, verificationCode, type FeedReport, type FeedSettings, type LeftOut } from './feed'
import { plainText } from './markdown'
import { preorderOn } from './preorder'
import { preorderOf } from './products'
import { dayIn } from './report'
import type { Group } from './pricing'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

export const FEED_TTL = 3_600_000
/** Products read at a time, until the feed is full. */
const CHUNK = 100
/** Products named per reason on the admin page. */
const NAMED = 20
const ZONES: Record<string, string> = { 'Asia/Jakarta': '+0700', 'Asia/Makassar': '+0800', 'Asia/Jayapura': '+0900' }

export function feedSettings(sql: SqlStorage): FeedSettings {
  return storefrontCacheOf(sql).feed ??= { on: getSetting(sql, 'shopkit.feed'), token: getSetting(sql, 'shopkit.feedToken'), verification: getSetting(sql, 'shopkit.googleVerification') }
}

/** 32 characters nobody can guess. */
const newToken = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('')

/** The feed gets its address the first time it is turned on, and keeps it while off. */
export function saveFeed(storage: Storage, actorId: number, input: unknown): FeedSettings | FieldErrors {
  const { on, verification } = (input ?? {}) as { on?: unknown; verification?: unknown }
  const code = validateSetting(registry.settings['shopkit.googleVerification'], typeof verification === 'string' ? verificationCode(verification) : verification)
  if (typeof on !== 'boolean') return { errors: { on: 'Pilih aktif atau tidak.' } }
  if (!code.ok) return { errors: { verification: code.error } }
  const { sql } = storage
  return storage.transactionSync(() => {
    const token = getSetting(sql, 'shopkit.feedToken') || (on ? newToken() : '')
    putSetting(sql, 'shopkit.feed', on, actorId)
    putSetting(sql, 'shopkit.feedToken', token, actorId)
    putSetting(sql, 'shopkit.googleVerification', code.value, actorId)
    return { on, token, verification: code.value as string }
  })
}

/** Buat alamat baru: the old address answers 404 from now on. */
export function renewFeed(sql: SqlStorage, actorId: number): FeedSettings {
  const token = newToken()
  putSetting(sql, 'shopkit.feedToken', token, actorId)
  return { on: getSetting(sql, 'shopkit.feed'), token, verification: getSetting(sql, 'shopkit.googleVerification') }
}

/** The file behind an address; null when the feed is off or the address is wrong, before any product is read. */
export function feedFile(sql: SqlStorage, token: string, origin: string, now = Date.now()): Uint8Array | null {
  const settings = feedSettings(sql)
  if (!settings.on || !settings.token || token !== settings.token) return null
  return builtFeed(sql, origin, now).file
}

export const feedReport = (sql: SqlStorage, origin: string, now = Date.now()): FeedReport => builtFeed(sql, origin, now).report

/** The last one made is kept: a store has one address that catalogs read. */
function builtFeed(sql: SqlStorage, origin: string, now: number) {
  const cache = discoveryCacheOf(sql)
  if (cache.feed?.origin === origin && now - cache.feed.at < FEED_TTL) return cache.feed
  const { items, report } = readFeed(sql, origin, now)
  return cache.feed = { at: now, origin, report, file: new TextEncoder().encode(feedXml(origin, getSetting(sql, 'site.title'), items)) }
}

type Row = { id: number; code: string; slug: string; name: string; visibility: string; category_id: number | null; min_qty: number; track_stock: number; allow_backorder: number
  seo_hidden: number; digital: number; preorder_days: number | null; preorder_date: string | null; price_max: number | null; stock_total: number; archived_at: number | null; has_image: number }
type Opts = { opt0: number | null; opt1: number | null; opt2: number | null }

function readFeed(sql: SqlStorage, origin: string, now: number): { items: string[]; report: FeedReport } {
  const timeZone = getSetting(sql, 'shopkit.timezone'), preorders = preorderOn(sql)
  const store = { today: dayIn(now, timeZone), hideSoldOut: getSetting(sql, 'shopkit.outOfStock') === 'hide' }
  const left = new Map<LeftOut, FeedReport['left'][number]>()
  const leave = (reason: LeftOut, code: string, name: string) => {
    const entry = left.get(reason) ?? { reason, count: 0, products: [] }
    entry.count++
    if (entry.products.length < NAMED) entry.products.push({ code, name })
    left.set(reason, entry)
  }
  // The newest first, so a new product is in a full feed.
  const wanted: (Row & { preorder: ReturnType<typeof preorderOf> })[] = []
  for (const row of sql.exec<Row>(`SELECT id, code, slug, name, visibility, category_id, min_qty, track_stock, allow_backorder, seo_hidden, digital, preorder_days, preorder_date, price_max, stock_total, archived_at,
      EXISTS (SELECT 1 FROM shopkit_product_images i WHERE i.product_id = p.id) AS has_image FROM shopkit_products p ORDER BY id DESC`)) {
    const preorder = preorders ? preorderOf(row) : null
    const reason = leftOut({ archived: row.archived_at !== null, visibility: row.visibility, seoHidden: !!row.seo_hidden, digital: !!row.digital, priceMax: row.price_max, hasImage: !!row.has_image, preorder,
      soldOut: !!row.track_stock && !row.allow_backorder && row.stock_total <= 0 }, store)
    if (reason) leave(reason, row.code, row.name)
    else wanted.push({ ...row, preorder })
  }
  for (const bundle of sql.exec<{ code: string; name: string }>("SELECT code, name FROM shopkit_bundles WHERE visibility = 'public' ORDER BY id DESC")) leave('bundle', bundle.code, bundle.name)

  const categories = new Map(sql.exec<{ id: number; name: string }>('SELECT id, name FROM shopkit_categories').toArray().map((c) => [c.id, c.name]))
  const items: string[] = []
  let more = false
  for (let start = 0; start < wanted.length && !more; start += CHUNK) {
    const chunk = wanted.slice(start, start + CHUNK)
    // By range, in the order of each table's key: a list of ids would read and sort about twice the rows.
    const range = [chunk.at(-1)!.id, chunk[0]!.id]
    const byProduct = <T extends Record<string, SqlStorageValue>>(columns: string, table: string, order: string) => {
      const rows = new Map<number, T[]>()
      for (const row of sql.exec<T & { product_id: number }>(`SELECT product_id, ${columns} FROM ${table} WHERE product_id BETWEEN ? AND ? ORDER BY product_id, ${order}`, ...range)) {
        const list = rows.get(row.product_id)
        if (list) list.push(row); else rows.set(row.product_id, [row])
      }
      return (id: number) => rows.get(id) ?? []
    }
    const descriptions = new Map(sql.exec<{ id: number; description: string }>('SELECT id, description FROM shopkit_products WHERE id BETWEEN ? AND ?', ...range).toArray().map((r) => [r.id, r.description]))
    const images = byProduct<{ key: string }>('key', 'shopkit_product_images', 'position')
    const groups = byProduct<{ position: number; name: string }>('position, name', 'shopkit_variation_groups', 'position')
    const options = byProduct<{ group_position: number; ref: number; name: string }>('group_position, ref, name', 'shopkit_variation_options', 'group_position, position')
    const prices = byProduct<Opts & { min_qty: number; price: number; compare_at: number | null }>('opt0, opt1, opt2, min_qty, price, compare_at', 'shopkit_price_rules', 'position')
    const stock = byProduct<Opts & { stock: number }>('opt0, opt1, opt2, stock', 'shopkit_stock_rules', 'position')
    for (const p of chunk) {
      const all = options(p.id)
      const own: Group[] = groups(p.id).map((g) => ({ name: g.name, options: all.filter((o) => o.group_position === g.position).map(({ ref, name }) => ({ ref, name })) }))
      const opts = (row: Opts) => [row.opt0, row.opt1, row.opt2].slice(0, own.length)
      const made = feedItems({
        code: p.code, slug: p.slug, name: p.name, minQty: p.min_qty, preorder: p.preorder, images: images(p.id).map((i) => i.key),
        category: p.category_id === null ? null : categories.get(p.category_id) ?? null, description: plainText((descriptions.get(p.id) ?? '').slice(0, FEED_DESCRIPTION * 2), FEED_DESCRIPTION),
        groups: own, trackStock: !!p.track_stock, allowBackorder: !!p.allow_backorder,
        priceRules: prices(p.id).map((r) => ({ opts: opts(r), minQty: r.min_qty, price: r.price, compareAt: r.compare_at })), stock: stock(p.id).map((r) => ({ opts: opts(r), stock: r.stock })),
      }, origin, ZONES[timeZone] ?? '+0700', FEED_LIMIT - items.length)
      items.push(...made.items)
      if (made.more) { more = true; break }
    }
  }
  return { items, report: { items: items.length, more, left: [...left.values()] } }
}
