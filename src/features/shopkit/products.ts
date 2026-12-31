// Products, categories, and stock. Runs only inside the Durable Object. Every save is one transaction: the product,
// its groups, rules, and images, the stock history, and the list columns (price_min, price_max, stock_total).
import type { ListPage } from '@/features/list/contract'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import {
  slugify, type Category, type DigitalFile, type FieldErrors, type PreOrder, type Group, type Opts, type Product, type ProductInput, type ProductSummary,
  type StockHistoryRow, type StockRow, type Visibility,
} from './contract'
import { ruleLabel, summarize } from './pricing'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'

/** A new public code like Berdu's (`P-7gFhC`), unused. */
function newCode(sql: SqlStorage): string {
  for (;;) {
    const code = 'P-' + [...crypto.getRandomValues(new Uint8Array(5))].map((b) => ALPHABET[b % ALPHABET.length]).join('')
    if (!sql.exec('SELECT 1 FROM shopkit_products WHERE code = ?', code).toArray().length) return code
  }
}

const slugTaken = (sql: SqlStorage, slug: string, exceptId: number | null) =>
  sql.exec('SELECT 1 FROM shopkit_products WHERE slug = ? AND id IS NOT ?', slug, exceptId).toArray().length > 0

/** `base`, or `base-2`, `base-3`… the first one no other product uses. */
function freeSlug(sql: SqlStorage, base: string, exceptId: number | null): string {
  const root = base || 'produk'
  for (let n = 1; ; n++) {
    const slug = n === 1 ? root : `${root.slice(0, 75)}-${n}`
    if (!slugTaken(sql, slug, exceptId)) return slug
  }
}

const optsOf = (row: Record<string, SqlStorageValue>, groups: number): Opts =>
  Array.from({ length: groups }, (_, i) => (row[`opt${i}`] as number | null) ?? null)
const optParams = (opts: Opts) => [opts[0] ?? null, opts[1] ?? null, opts[2] ?? null]

function loadGroups(sql: SqlStorage, productId: number): Group[] {
  const groups = sql.exec<{ position: number; name: string }>('SELECT position, name FROM shopkit_variation_groups WHERE product_id = ? ORDER BY position', productId).toArray()
  const options = sql.exec<{ group_position: number; ref: number; name: string }>(
    'SELECT group_position, ref, name FROM shopkit_variation_options WHERE product_id = ? ORDER BY group_position, position', productId).toArray()
  return groups.map((group) => ({ name: group.name, options: options.filter((o) => o.group_position === group.position).map((o) => ({ ref: o.ref, name: o.name })) }))
}

type ProductRow = {
  id: number; code: string; name: string; slug: string; description: string; visibility: Visibility; category_id: number | null; tags: string
  min_qty: number; max_qty: number | null; track_stock: number; allow_backorder: number; length: number | null; width: number | null; height: number | null
  vary_price: number; vary_stock: number; vary_weight: number; wholesale: number; seo_title: string; seo_description: string; seo_hidden: number; spec_table_id: number | null; digital: number; digital_note: string
  preorder_days: number | null; preorder_date: string | null
  created_at: number; updated_at: number; archived_at: number | null
}

function load(sql: SqlStorage, row: ProductRow): Product {
  const groups = loadGroups(sql, row.id)
  const n = groups.length
  return {
    id: row.id, code: row.code, name: row.name, slug: row.slug, description: row.description, visibility: row.visibility,
    categoryId: row.category_id, tags: JSON.parse(row.tags) as string[],
    images: sql.exec<{ key: string }>('SELECT key FROM shopkit_product_images WHERE product_id = ? ORDER BY position', row.id).toArray().map((r) => r.key),
    minQty: row.min_qty, maxQty: row.max_qty, trackStock: !!row.track_stock, allowBackorder: !!row.allow_backorder,
    length: row.length, width: row.width, height: row.height,
    varyPrice: !!row.vary_price, varyStock: !!row.vary_stock, varyWeight: !!row.vary_weight, wholesale: !!row.wholesale,
    seoTitle: row.seo_title, seoDescription: row.seo_description, seoHidden: !!row.seo_hidden, specTableId: row.spec_table_id,
    digital: !!row.digital, digitalNote: row.digital_note, digitalFiles: digitalFilesOf(sql, row.id),
    preorder: preorderOf(row),
    groups,
    priceRules: sql.exec('SELECT * FROM shopkit_price_rules WHERE product_id = ? ORDER BY position', row.id).toArray()
      .map((r) => ({ opts: optsOf(r, n), minQty: r.min_qty as number, price: r.price as number, compareAt: r.compare_at as number | null, cost: r.cost as number | null })),
    resellerRules: sql.exec('SELECT * FROM shopkit_reseller_prices WHERE product_id = ? ORDER BY group_id, position', row.id).toArray()
      .map((r) => ({ groupId: r.group_id as number, opts: optsOf(r, n), minQty: r.min_qty as number, price: r.price as number })),
    stockRules: sql.exec('SELECT * FROM shopkit_stock_rules WHERE product_id = ? ORDER BY position', row.id).toArray()
      .map((r) => ({ id: r.id as number, opts: optsOf(r, n), sku: r.sku as string, stock: r.stock as number })),
    weightRules: sql.exec('SELECT * FROM shopkit_weight_rules WHERE product_id = ? ORDER BY position', row.id).toArray()
      .map((r) => ({ opts: optsOf(r, n), grams: r.grams as number })),
    archivedAt: row.archived_at,
    createdAt: row.created_at, updatedAt: row.updated_at,
  }
}

export function productBySlug(sql: SqlStorage, slug: string): Product | null {
  const row = sql.exec<ProductRow>('SELECT * FROM shopkit_products WHERE slug = ?', slug).toArray()[0]
  return row ? load(sql, row) : null
}

export function getProduct(sql: SqlStorage, code: string): Product | null {
  const row = sql.exec<ProductRow>('SELECT * FROM shopkit_products WHERE code = ?', code).toArray()[0]
  return row ? load(sql, row) : null
}

const PRODUCT_LIST: ListSpec = {
  search: 'name',
  sort: { name: 'name COLLATE NOCASE', price_min: 'price_min', stock_total: 'stock_total', updated_at: 'updated_at', created_at: 'id' },
  defaultSort: '-created_at',
  facets: { visibility: { column: 'visibility', values: { public: 'public', hidden: 'hidden', link: 'link' } } },
}

const PRODUCT_ROWS = `(SELECT p.id, p.code, p.name, p.slug, p.visibility, p.price_min, p.price_max, p.track_stock, p.stock_total, p.updated_at,
  c.name AS category, (SELECT key FROM shopkit_product_images i WHERE i.product_id = p.id ORDER BY position LIMIT 1) AS image
  FROM shopkit_products p LEFT JOIN shopkit_categories c ON c.id = p.category_id WHERE p.archived_at IS NULL)`
const ARCHIVED_ROWS = PRODUCT_ROWS.replace('p.archived_at IS NULL', 'p.archived_at IS NOT NULL')

/** The product list; `archived=1` lists the archive instead. */
export function listProducts(sql: SqlStorage, search: string): ListPage<ProductSummary> {
  const params = new URLSearchParams(search)
  return listPage<ProductSummary>(sql, params.get('archived') === '1' ? ARCHIVED_ROWS : PRODUCT_ROWS, '*', PRODUCT_LIST, parseListQuery(params, PRODUCT_LIST))
}

export function writeHistory(sql: SqlStorage, entry: { productId: number; ruleId: number; productName: string; rule: string; change: number; final: number; reason: string; ref?: string | null; actorId: number | null }) {
  sql.exec(`INSERT INTO shopkit_stock_history (product_id, stock_rule_id, product_name, rule, change, final, reason, ref, actor_id, at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, entry.productId, entry.ruleId, entry.productName, entry.rule, entry.change, entry.final, entry.reason, entry.ref ?? null, entry.actorId, Date.now())
}

export function refreshStockTotal(sql: SqlStorage, productId: number) {
  sql.exec(`UPDATE shopkit_products SET stock_total = CASE WHEN track_stock = 1
    THEN (SELECT coalesce(sum(stock), 0) FROM shopkit_stock_rules WHERE product_id = ?) ELSE 0 END WHERE id = ?`, productId, productId)
}

export type SaveResult = { product: Product; unusedImages: string[] } | FieldErrors | null

/** The form of staff who may not see cost prices: each price rule keeps the cost stored for its options (and quantity). */
function withStoredCosts(sql: SqlStorage, input: ProductInput, code?: string): ProductInput {
  const stored = code === undefined ? [] : getProduct(sql, code)?.priceRules ?? []
  return { ...input, priceRules: input.priceRules.map((rule) => {
    const same = stored.filter((r) => r.opts.join() === rule.opts.join())
    return { ...rule, cost: (same.find((r) => r.minQty === rule.minQty) ?? same[0])?.cost ?? null }
  }) }
}

/**
 * Creates a product (`code` undefined) or replaces one's form. Answers null for an unknown code. Stock rules keep
 * their ids (orders and history point at them); each change of a rule's stock is written to the history.
 * `unusedImages` are the images this save dropped that no product uses any more: the route deletes them from R2.
 */
export function saveProduct(storage: Storage, actorId: number, form: ProductInput, code?: string, costs = true): SaveResult {
  const { sql } = storage
  const input = costs ? form : withStoredCosts(sql, form, code)
  const existing = code === undefined ? null : sql.exec<{ id: number }>('SELECT id FROM shopkit_products WHERE code = ?', code).toArray()[0]
  if (code !== undefined && !existing) return null
  const id = existing?.id ?? null

  const errors: Record<string, string> = {}
  if (input.categoryId !== null && !sql.exec('SELECT 1 FROM shopkit_categories WHERE id = ?', input.categoryId).toArray().length) errors.categoryId = 'Kategori tidak ditemukan.'
  if (input.slug && slugTaken(sql, input.slug, id)) errors.slug = 'Slug sudah dipakai produk lain.'
  if (input.specTableId && !sql.exec('SELECT 1 FROM shopkit_spec_tables WHERE id = ?', input.specTableId).toArray().length) errors.specTableId = 'Spesifikasi tidak ditemukan. Muat ulang halaman.'
  const oldStock = new Map(id === null ? [] : sql.exec<{ id: number; stock: number }>('SELECT id, stock FROM shopkit_stock_rules WHERE product_id = ?', id).toArray().map((r) => [r.id, r.stock]))
  if (input.stockRules.some((rule) => rule.id !== undefined && !oldStock.has(rule.id))) errors.stockRules = 'Aturan stok tidak ditemukan. Muat ulang halaman.'
  if (input.resellerRules.some((rule) => !sql.exec('SELECT 1 FROM shopkit_reseller_groups WHERE id = ?', rule.groupId).toArray().length)) errors.resellerRules = 'Grup reseller tidak ditemukan. Muat ulang halaman.'
  if (Object.keys(errors).length) return { errors }

  const oldImages = id === null ? [] : sql.exec<{ key: string }>('SELECT key FROM shopkit_product_images WHERE product_id = ?', id).toArray().map((r) => r.key)
  const oldFiles = id === null ? [] : digitalFilesOf(sql, id).flatMap((f) => (f.kind === 'file' ? [f.key] : []))
  const summary = summarize(input)
  const stockTotal = input.trackStock ? input.stockRules.reduce((sum, rule) => sum + rule.stock, 0) : 0
  const now = Date.now()
  const slug = input.slug || freeSlug(sql, slugify(input.name), id)

  const productId = storage.transactionSync(() => {
    const values = [input.name, slug, input.description, input.visibility, input.categoryId, JSON.stringify(input.tags), input.minQty, input.maxQty,
      +input.trackStock, +input.allowBackorder, input.length, input.width, input.height, +input.varyPrice, +input.varyStock, +input.varyWeight,
      +input.wholesale, input.seoTitle, input.seoDescription, +input.seoHidden, summary.priceRange?.[0] ?? null, summary.priceRange?.[1] ?? null, stockTotal]
    const productId = id === null
      ? sql.exec<{ id: number }>(`INSERT INTO shopkit_products (name, slug, description, visibility, category_id, tags, min_qty, max_qty, track_stock,
          allow_backorder, length, width, height, vary_price, vary_stock, vary_weight, wholesale, seo_title, seo_description, seo_hidden,
          price_min, price_max, stock_total, code, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`, ...values, newCode(sql), now, now).one().id
      : (sql.exec(`UPDATE shopkit_products SET name = ?, slug = ?, description = ?, visibility = ?, category_id = ?, tags = ?, min_qty = ?, max_qty = ?,
          track_stock = ?, allow_backorder = ?, length = ?, width = ?, height = ?, vary_price = ?, vary_stock = ?, vary_weight = ?, wholesale = ?,
          seo_title = ?, seo_description = ?, seo_hidden = ?, price_min = ?, price_max = ?, stock_total = ?, updated_at = ? WHERE id = ?`, ...values, now, id),
        // An archived product stays hidden whatever the form says, until it is restored.
        sql.exec(`UPDATE shopkit_products SET visibility = 'hidden' WHERE id = ? AND archived_at IS NOT NULL`, id), id)

    sql.exec('UPDATE shopkit_products SET spec_table_id = ?, digital = ?, digital_note = ?, preorder_days = ?, preorder_date = ? WHERE id = ?',
      input.specTableId ?? null, +!!input.digital, input.digitalNote ?? '', input.preorder?.days ?? null, input.preorder?.date ?? null, productId)
    sql.exec('DELETE FROM shopkit_digital_files WHERE product_id = ?', productId)
    ;(input.digitalFiles ?? []).forEach((f, position) => sql.exec('INSERT INTO shopkit_digital_files (product_id, position, kind, name, key, url, size) VALUES (?, ?, ?, ?, ?, ?, ?)',
      productId, position, f.kind, f.name, f.kind === 'file' ? f.key : null, f.kind === 'link' ? f.url : null, f.kind === 'file' ? f.size : null))
    for (const table of ['shopkit_product_images', 'shopkit_variation_groups', 'shopkit_variation_options', 'shopkit_price_rules', 'shopkit_reseller_prices', 'shopkit_weight_rules']) {
      sql.exec(`DELETE FROM ${table} WHERE product_id = ?`, productId)
    }
    input.images.forEach((key, position) => sql.exec('INSERT INTO shopkit_product_images (product_id, position, key) VALUES (?, ?, ?)', productId, position, key))
    input.groups.forEach((group, g) => {
      sql.exec('INSERT INTO shopkit_variation_groups (product_id, position, name) VALUES (?, ?, ?)', productId, g, group.name)
      group.options.forEach((option, position) => sql.exec('INSERT INTO shopkit_variation_options (product_id, group_position, ref, position, name) VALUES (?, ?, ?, ?, ?)',
        productId, g, option.ref, position, option.name))
    })
    input.priceRules.forEach((rule, position) => sql.exec(`INSERT INTO shopkit_price_rules (product_id, position, opt0, opt1, opt2, min_qty, price, compare_at, cost)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, productId, position, ...optParams(rule.opts), rule.minQty, rule.price, rule.compareAt, rule.cost))
    input.resellerRules.forEach((rule, position) => sql.exec(`INSERT INTO shopkit_reseller_prices (product_id, group_id, position, opt0, opt1, opt2, min_qty, price)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, productId, rule.groupId, position, ...optParams(rule.opts), rule.minQty, rule.price))
    input.weightRules.forEach((rule, position) => sql.exec('INSERT INTO shopkit_weight_rules (product_id, position, opt0, opt1, opt2, grams) VALUES (?, ?, ?, ?, ?, ?)',
      productId, position, ...optParams(rule.opts), rule.grams))

    const kept = new Set(input.stockRules.flatMap((rule) => (rule.id === undefined ? [] : [rule.id])))
    for (const ruleId of oldStock.keys()) if (!kept.has(ruleId)) sql.exec('DELETE FROM shopkit_stock_rules WHERE id = ?', ruleId)
    input.stockRules.forEach((rule, position) => {
      const ruleId = rule.id === undefined
        ? sql.exec<{ id: number }>('INSERT INTO shopkit_stock_rules (product_id, position, opt0, opt1, opt2, sku, stock) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id',
          productId, position, ...optParams(rule.opts), rule.sku, rule.stock).one().id
        : (sql.exec('UPDATE shopkit_stock_rules SET position = ?, opt0 = ?, opt1 = ?, opt2 = ?, sku = ?, stock = ? WHERE id = ?', position, ...optParams(rule.opts), rule.sku, rule.stock, rule.id), rule.id)
      const change = rule.stock - (rule.id === undefined ? 0 : oldStock.get(rule.id)!)
      if (change !== 0) writeHistory(sql, { productId, ruleId, productName: input.name, rule: ruleLabel(input.groups, rule.opts), change, final: rule.stock, reason: 'edit', actorId })
    })
    return productId
  })

  const files = new Set((input.digitalFiles ?? []).flatMap((f) => (f.kind === 'file' ? [f.key] : [])))
  const dropped = [...oldImages.filter((key) => !input.images.includes(key)), ...oldFiles.filter((key) => !files.has(key))]
  return { product: load(sql, sql.exec<ProductRow>('SELECT * FROM shopkit_products WHERE id = ?', productId).one()), unusedImages: unusedMedia(sql, dropped) }
}

/** A hidden copy without stock, named "(Salinan)". Images are shared, not copied. */
export function duplicateProduct(storage: Storage, actorId: number, code: string): SaveResult {
  const source = getProduct(storage.sql, code)
  if (!source) return null
  const { id: _id, code: _code, createdAt: _c, updatedAt: _u, archivedAt: _a, ...input } = source
  return saveProduct(storage, actorId, {
    ...input, name: `${source.name} (Salinan)`.slice(0, 200), slug: '', visibility: 'hidden',
    stockRules: source.stockRules.map(({ opts, sku }) => ({ opts, sku, stock: 0 })),
  })
}

/**
 * Deletes a product; its stock history stays, with the name it had. Answers the images nothing uses any more.
 * A product some order or PO List period names is archived instead: hidden, out of the lists, and restorable, so orders, reports, and
 * Duplikat still find it.
 */
export function deleteProduct(storage: Storage, code: string): { archived: boolean; unusedImages: string[] } | null {
  const { sql } = storage
  const row = sql.exec<{ id: number }>('SELECT id FROM shopkit_products WHERE code = ?', code).toArray()[0]
  if (!row) return null
  if (sql.exec('SELECT 1 FROM shopkit_order_items WHERE product_id = ?1 UNION ALL SELECT 1 FROM shopkit_po_items WHERE product_id = ?1 LIMIT 1', row.id).toArray().length) {
    sql.exec(`UPDATE shopkit_products SET archived_at = coalesce(archived_at, ?), visibility = 'hidden' WHERE id = ?`, Date.now(), row.id)
    return { archived: true, unusedImages: [] }
  }
  const images = sql.exec<{ key: string }>(`SELECT key FROM shopkit_product_images WHERE product_id = ?1
    UNION SELECT key FROM shopkit_digital_files WHERE product_id = ?1 AND key IS NOT NULL`, row.id).toArray().map((r) => r.key)
  sql.exec('DELETE FROM shopkit_products WHERE id = ?', row.id)
  return { archived: false, unusedImages: unusedMedia(sql, images) }
}

/** Takes a product out of the archive. It stays hidden: staff choose when it sells again. */
export function restoreProduct(sql: SqlStorage, code: string): Product | null {
  if (!sql.exec('SELECT 1 FROM shopkit_products WHERE code = ?', code).toArray().length) return null
  sql.exec('UPDATE shopkit_products SET archived_at = NULL, updated_at = ? WHERE code = ?', Date.now(), code)
  return getProduct(sql, code)
}

/** The given image keys that no product or courier uses. Banners and other images join here when they exist. */
/** A product's or order item's pre-order estimate from its columns; null for ready stock. */
export function preorderOf(row: { preorder_days: number | null; preorder_date: string | null }): PreOrder | null {
  return row.preorder_days !== null ? { days: row.preorder_days } : row.preorder_date !== null ? { date: row.preorder_date } : null
}

/** A digital product's files and links, in order. */
export function digitalFilesOf(sql: SqlStorage, productId: number): DigitalFile[] {
  return sql.exec<{ kind: 'file' | 'link'; name: string; key: string | null; url: string | null; size: number | null }>(
    'SELECT kind, name, key, url, size FROM shopkit_digital_files WHERE product_id = ? ORDER BY position', productId).toArray()
    .map((f) => (f.kind === 'file' ? { kind: 'file', key: f.key!, name: f.name, size: f.size ?? 0 } : { kind: 'link', name: f.name, url: f.url! }))
}

export function unusedMedia(sql: SqlStorage, keys: string[]): string[] {
  // EXISTS terms, not a UNION: SQLite in a Durable Object takes at most five terms in one compound SELECT.
  const uses = ['product_images WHERE key = ?1', 'couriers WHERE image = ?1', 'order_payments WHERE proof = ?1', 'digital_files WHERE key = ?1',
    'bundles WHERE image = ?1', 'rewards WHERE image = ?1', 'pages WHERE instr(body, ?1)'].map((from) => `EXISTS (SELECT 1 FROM shopkit_${from})`).join(' OR ')
  return [...new Set(keys)].filter((key) => !sql.exec<{ used: number }>(`SELECT ${uses} AS used`, key).one().used)
}

// ---------------------------------------------------------------------------------------------------------------
// Categories

export function listCategories(sql: SqlStorage): Category[] {
  return sql.exec<Category>(`SELECT c.id, c.name, c.slug, c.position, (SELECT count(*) FROM shopkit_products p WHERE p.category_id = c.id) AS products
    FROM shopkit_categories c ORDER BY c.position, c.name COLLATE NOCASE`).toArray()
}

function categoryName(input: unknown): string | null {
  const name = input && typeof input === 'object' ? (input as { name?: unknown }).name : null
  return typeof name === 'string' && name.trim().length >= 1 && name.trim().length <= 80 ? name.trim() : null
}

function freeCategorySlug(sql: SqlStorage, name: string, exceptId: number | null) {
  const root = slugify(name) || 'kategori'
  for (let n = 1; ; n++) {
    const slug = n === 1 ? root : `${root}-${n}`
    if (!sql.exec('SELECT 1 FROM shopkit_categories WHERE slug = ? AND id IS NOT ?', slug, exceptId).toArray().length) return slug
  }
}

/** Creates (`id` undefined) or renames a category. Null for an unknown id. */
export function saveCategory(sql: SqlStorage, input: unknown, id?: number): Category | FieldErrors | null {
  const name = categoryName(input)
  if (!name) return { errors: { name: 'Isi nama kategori (maks. 80 karakter).' } }
  if (id !== undefined && !sql.exec('SELECT 1 FROM shopkit_categories WHERE id = ?', id).toArray().length) return null
  if (sql.exec('SELECT 1 FROM shopkit_categories WHERE name = ? AND id IS NOT ?', name, id ?? null).toArray().length) return { errors: { name: 'Kategori sudah ada.' } }
  const slug = freeCategorySlug(sql, name, id ?? null)
  const saved = id === undefined
    ? sql.exec<{ id: number }>('INSERT INTO shopkit_categories (name, slug, position) VALUES (?, ?, (SELECT coalesce(max(position), -1) + 1 FROM shopkit_categories)) RETURNING id', name, slug).one().id
    : (sql.exec('UPDATE shopkit_categories SET name = ?, slug = ? WHERE id = ?', name, slug, id), id)
  return listCategories(sql).find((c) => c.id === saved)!
}

export function deleteCategory(sql: SqlStorage, id: number): boolean {
  return sql.exec('DELETE FROM shopkit_categories WHERE id = ? RETURNING id', id).toArray().length > 0
}

/** Puts the given categories first, in this order. */
export function orderCategories(storage: Storage, ids: number[]): Category[] {
  storage.transactionSync(() => ids.forEach((id, position) => storage.sql.exec('UPDATE shopkit_categories SET position = ? WHERE id = ?', position, id)))
  return listCategories(storage.sql)
}

// ---------------------------------------------------------------------------------------------------------------
// Kelola Stok and Riwayat Stok

const INVENTORY_ROWS = `(SELECT r.id, r.product_id, r.opt0, r.opt1, r.opt2, r.sku, r.stock, p.code AS product_code, p.name AS product_name
  FROM shopkit_stock_rules r JOIN shopkit_products p ON p.id = r.product_id WHERE p.track_stock = 1 AND p.archived_at IS NULL)`
const INVENTORY_LIST: ListSpec = {
  search: `product_name || ' ' || sku`,
  sort: { stock: 'stock', product_name: 'product_name COLLATE NOCASE' },
  defaultSort: 'stock',
  facets: {},
}

type InventoryRow = { id: number; product_id: number; opt0: number | null; opt1: number | null; opt2: number | null; sku: string; stock: number; product_code: string; product_name: string }

function stockRow(sql: SqlStorage, row: InventoryRow, cache = new Map<number, Group[]>()): StockRow {
  if (!cache.has(row.product_id)) cache.set(row.product_id, loadGroups(sql, row.product_id))
  const groups = cache.get(row.product_id)!
  return { id: row.id, product_code: row.product_code, product_name: row.product_name, rule: ruleLabel(groups, optsOf(row, groups.length)), sku: row.sku, stock: row.stock }
}

export function listInventory(sql: SqlStorage, search: string): ListPage<StockRow> {
  const page = listPage<InventoryRow>(sql, INVENTORY_ROWS, '*', INVENTORY_LIST, parseListQuery(new URLSearchParams(search), INVENTORY_LIST))
  const cache = new Map<number, Group[]>()
  return { total: page.total, items: page.items.map((row) => stockRow(sql, row, cache)) }
}

/** Kelola Stok: **Tambah** adds `qty` (may be negative), **Setel** sets the stock to `qty`. */
export function adjustStock(storage: Storage, actorId: number, id: number, mode: 'add' | 'set', qty: number): StockRow | null {
  const { sql } = storage
  const row = sql.exec<InventoryRow>(`SELECT * FROM ${INVENTORY_ROWS} WHERE id = ?`, id).toArray()[0]
  if (!row) return null
  const final = mode === 'add' ? row.stock + qty : qty
  const label = stockRow(sql, row).rule
  storage.transactionSync(() => {
    sql.exec('UPDATE shopkit_stock_rules SET stock = ? WHERE id = ?', final, id)
    if (final !== row.stock) writeHistory(sql, { productId: row.product_id, ruleId: id, productName: row.product_name, rule: label, change: final - row.stock, final, reason: mode, actorId })
    refreshStockTotal(sql, row.product_id)
  })
  return { ...stockRow(sql, row), stock: final }
}

const HISTORY_ROWS = `(SELECT h.id, p.code AS product_code, h.product_name, h.rule, h.change, h.final, h.reason, h.ref, u.username AS actor, h.at
  FROM shopkit_stock_history h LEFT JOIN shopkit_products p ON p.id = h.product_id LEFT JOIN users u ON u.id = h.actor_id)`
const HISTORY_LIST: ListSpec = { search: 'product_name', sort: { id: 'id' }, defaultSort: '-id', facets: {} }

export function listStockHistory(sql: SqlStorage, search: string): ListPage<StockHistoryRow> {
  return listPage<StockHistoryRow>(sql, HISTORY_ROWS, '*', HISTORY_LIST, parseListQuery(new URLSearchParams(search), HISTORY_LIST))
}
