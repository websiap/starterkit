// Products and their boards. Runs only inside the Durable Object. A record of another product answers like a missing
// one: every query takes the product id, and each check sits in the same synchronous block as the write after it.
import { DEFAULT_BOARDS, DEFAULT_COLLECTION, DEFAULT_SETTINGS, RESERVED_COLLECTION_SLUGS, LIMITS, readSettings, slugify, type Board, type BoardInput, type Product, type ProductCreateInput, type ProductPatch, type ProductSummary } from './contract'
import { feedbackCacheOf, setBounded } from './cache'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

type ProductRow = {
  id: number; slug: string; name: string; widget_domains: string; sso_set: number; ai_enabled: number; ai_model: string | null
  settings: string; position: number; archived_at: number | null; logo_version: number | null; created_at: number; updated_at: number
}

const PRODUCT_COLUMNS = `p.id, p.slug, p.name, p.widget_domains, p.sso_secret IS NOT NULL AS sso_set, p.ai_enabled, p.ai_model, p.settings,
  p.position, p.archived_at, l.version AS logo_version, p.created_at, p.updated_at`
const PRODUCT_FROM = 'fb_products p LEFT JOIN fb_product_logos l ON l.product_id = p.id'

const toProduct = ({ sso_set, ai_enabled, settings, ...row }: ProductRow): Product =>
  ({ ...row, sso_configured: sso_set === 1, ai_enabled: ai_enabled === 1, settings: readSettings(settings) })
const toSummary = (product: Product): ProductSummary =>
  ({ id: product.id, slug: product.slug, name: product.name, archived_at: product.archived_at, logo_version: product.logo_version, color: product.settings.color })

/** Every product, archived ones last, in the team's order. */
export function listProducts(sql: SqlStorage): Product[] {
  return sql.exec<ProductRow>(`SELECT ${PRODUCT_COLUMNS} FROM ${PRODUCT_FROM} ORDER BY p.archived_at IS NOT NULL, p.position, p.id`).toArray().map(toProduct)
}

/** The products staff work on (the product list and workspace): archived ones left out. */
export function listProductSummaries(sql: SqlStorage): ProductSummary[] {
  const cache = feedbackCacheOf(sql)
  if (cache.summaries) return cache.summaries
  const result = listProducts(sql).filter(product => product.archived_at === null).map(toSummary)
  cache.summaries = result
  return result
}

export function getProduct(sql: SqlStorage, id: number): Product | null {
  const row = sql.exec<ProductRow>(`SELECT ${PRODUCT_COLUMNS} FROM ${PRODUCT_FROM} WHERE p.id = ?`, id).toArray()[0]
  return row ? toProduct(row) : null
}

/** A product the public may see (portal, widget, logo): not archived. */
export function publicProduct(sql: SqlStorage, slug: string): Product | null {
  const cache = feedbackCacheOf(sql)
  if (cache.products.has(slug)) return cache.products.get(slug)!
  const row = sql.exec<ProductRow>(`SELECT ${PRODUCT_COLUMNS} FROM ${PRODUCT_FROM} WHERE p.slug = ? AND p.archived_at IS NULL`, slug).toArray()[0]
  const result = row ? toProduct(row) : null
  setBounded(cache.products, slug, result)
  return result
}

/** Creates a product with its default boards and help collection. `{ error: 'slug' }` when the slug is taken. */
export function createProduct(storage: Storage, input: ProductCreateInput, now = Date.now()): Product | { error: 'slug' } {
  const { sql } = storage
  if (sql.exec('SELECT 1 FROM fb_products WHERE slug = ?', input.slug).toArray().length) return { error: 'slug' }
  return storage.transactionSync(() => {
    const position = sql.exec<{ next: number }>('SELECT COALESCE(MAX(position), 0) + 1 AS next FROM fb_products').one().next
    const settings = JSON.stringify(input.color === DEFAULT_SETTINGS.color ? {} : { color: input.color })
    const { id } = sql.exec<{ id: number }>(`INSERT INTO fb_products (slug, name, settings, position, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?) RETURNING id`, input.slug, input.name, settings, position, now, now).one()
    DEFAULT_BOARDS.forEach((board, index) => sql.exec(`INSERT INTO fb_boards (product_id, slug, name, description, position, created_at)
      VALUES (?, ?, ?, ?, ?, ?)`, id, board.slug, board.name, board.description, index + 1, now))
    sql.exec(`INSERT INTO fb_collections (product_id, slug, name, description, position, created_at) VALUES (?, ?, ?, ?, 1, ?)`,
      id, DEFAULT_COLLECTION.slug, DEFAULT_COLLECTION.name, `Langkah pertama memakai ${input.name}.`, now)
    return getProduct(sql, id)!
  })
}

/** Applies a checked change. Settings are merged into the stored ones. Null when the product is missing. */
export function updateProduct(sql: SqlStorage, id: number, patch: ProductPatch, now = Date.now()): Product | null {
  const product = getProduct(sql, id)
  if (!product) return null
  const settings = patch.settings ? { ...stored(sql, id), ...patch.settings } : null
  sql.exec(`UPDATE fb_products SET name = COALESCE(?, name), widget_domains = COALESCE(?, widget_domains),
      ai_enabled = COALESCE(?, ai_enabled), ai_model = CASE WHEN ? THEN ? ELSE ai_model END, settings = COALESCE(?, settings), updated_at = ?
    WHERE id = ?`,
  patch.name ?? null, patch.widgetDomains ?? null, patch.aiEnabled === undefined ? null : Number(patch.aiEnabled),
  Number('aiModel' in patch), patch.aiModel ?? null, settings && JSON.stringify(settings), now, id)
  return getProduct(sql, id)
}

/** The stored settings object as saved (only the keys an admin changed), so new defaults still reach the others. */
function stored(sql: SqlStorage, id: number): Record<string, unknown> {
  try { return JSON.parse(sql.exec<{ settings: string }>('SELECT settings FROM fb_products WHERE id = ?', id).one().settings) } catch { return {} }
}

/** Stores the SSO secret (already encrypted by the route) or clears it. False when the product is missing. */
export function setSsoSecret(sql: SqlStorage, id: number, encrypted: string | null, now = Date.now()): boolean {
  return sql.exec('UPDATE fb_products SET sso_secret = ?, updated_at = ? WHERE id = ? RETURNING id', encrypted, now, id).toArray().length > 0
}

/** The encrypted SSO secret of a product the public may reach, or null. */
export function ssoSecret(sql: SqlStorage, id: number): string | null {
  return sql.exec<{ sso_secret: string | null }>('SELECT sso_secret FROM fb_products WHERE id = ? AND archived_at IS NULL', id).toArray()[0]?.sso_secret ?? null
}

/** Archives or restores a product: its portal and widget answer 404 while archived, its data stays. */
export function setArchived(sql: SqlStorage, id: number, archived: boolean, now = Date.now()): Product | null {
  const changed = sql.exec(`UPDATE fb_products SET archived_at = CASE WHEN ? THEN COALESCE(archived_at, ?) ELSE NULL END, updated_at = ?
    WHERE id = ? RETURNING id`, Number(archived), now, now, id).toArray().length
  return changed ? getProduct(sql, id) : null
}

// ---- Logo (the `brand` plugin's pattern: bytes in the database, a version in the URL) ----

/** Stores a logo checked by the route. Returns its new version, or null when the product is missing. */
export function saveLogo(sql: SqlStorage, productId: number, contentType: string, bytes: Uint8Array, now = Date.now()): { version: number } | null {
  if (!sql.exec('SELECT 1 FROM fb_products WHERE id = ?', productId).toArray().length) return null
  const last = sql.exec<{ version: number }>('SELECT version FROM fb_product_logos WHERE product_id = ?', productId).toArray()[0]?.version ?? 0
  const version = Math.max(now, last + 1)
  sql.exec(`INSERT INTO fb_product_logos (product_id, content_type, bytes, version) VALUES (?, ?, ?, ?)
    ON CONFLICT(product_id) DO UPDATE SET content_type = excluded.content_type, bytes = excluded.bytes, version = excluded.version`,
  productId, contentType, bytes, version)
  return { version }
}

export function removeLogo(sql: SqlStorage, productId: number): boolean {
  if (!sql.exec('SELECT 1 FROM fb_products WHERE id = ?', productId).toArray().length) return false
  sql.exec('DELETE FROM fb_product_logos WHERE product_id = ?', productId)
  return true
}

/** The logo of a product the public may see, or null. */
export function publicLogo(sql: SqlStorage, slug: string): { contentType: string; bytes: Uint8Array<ArrayBuffer> } | null {
  const row = sql.exec<{ content_type: string; bytes: ArrayBuffer }>(`SELECT l.content_type, l.bytes FROM fb_product_logos l
    JOIN fb_products p ON p.id = l.product_id WHERE p.slug = ? AND p.archived_at IS NULL`, slug).toArray()[0]
  return row ? { contentType: row.content_type, bytes: new Uint8Array(row.bytes) } : null
}

// ---- Boards ----

type BoardRow = Omit<Board, 'is_public' | 'accepts_posts'> & { is_public: number; accepts_posts: number }
const toBoard = ({ is_public, accepts_posts, ...row }: BoardRow): Board => ({ ...row, is_public: is_public === 1, accepts_posts: accepts_posts === 1 })
const BOARD_SELECT = `SELECT b.id, b.product_id, b.slug, b.name, b.description, b.position, b.is_public, b.accepts_posts,
  (SELECT COUNT(*) FROM fb_posts WHERE board_id = b.id) AS post_count FROM fb_boards b`

/** A product's boards in order, or null when the product is missing. */
export function listBoards(sql: SqlStorage, productId: number): Board[] | null {
  if (!sql.exec('SELECT 1 FROM fb_products WHERE id = ?', productId).toArray().length) return null
  return sql.exec<BoardRow>(`${BOARD_SELECT} WHERE b.product_id = ? ORDER BY b.position, b.id`, productId).toArray().map(toBoard)
}

const getBoard = (sql: SqlStorage, productId: number, id: number) =>
  sql.exec<BoardRow>(`${BOARD_SELECT} WHERE b.product_id = ? AND b.id = ?`, productId, id).toArray().map(toBoard)[0] ?? null

/**
 * A slug free in the product's `table`: the name's, with `-2`, `-3`, ... when taken. A collection never takes a slug
 * the portal uses for itself (`/bantuan/artikel/...`).
 */
export function freeSlug(sql: SqlStorage, table: 'fb_boards' | 'fb_posts' | 'fb_collections' | 'fb_articles' | 'fb_changelog', productId: number, name: string, fallback: string): string {
  const base = slugify(name) || fallback
  const reserved: readonly string[] = table === 'fb_collections' ? RESERVED_COLLECTION_SLUGS : []
  for (let n = 1; ; n++) {
    const slug = n === 1 ? base : `${base.slice(0, LIMITS.slug - 4).replace(/-+$/, '')}-${n}`
    if (reserved.includes(slug)) continue
    if (!sql.exec(`SELECT 1 FROM ${table} WHERE product_id = ? AND slug = ?`, productId, slug).toArray().length) return slug
  }
}

export function createBoard(sql: SqlStorage, productId: number, input: BoardInput, now = Date.now()): Board | null {
  if (!sql.exec('SELECT 1 FROM fb_products WHERE id = ?', productId).toArray().length) return null
  const position = sql.exec<{ next: number }>('SELECT COALESCE(MAX(position), 0) + 1 AS next FROM fb_boards WHERE product_id = ?', productId).one().next
  const { id } = sql.exec<{ id: number }>(`INSERT INTO fb_boards (product_id, slug, name, description, position, is_public, accepts_posts, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`, productId, freeSlug(sql, 'fb_boards', productId, input.name, 'papan'), input.name, input.description,
  position, Number(input.isPublic), Number(input.acceptsPosts), now).one()
  return getBoard(sql, productId, id)
}

/** Renames or changes a board; its slug stays (portal links keep working). */
export function updateBoard(sql: SqlStorage, productId: number, id: number, input: BoardInput): Board | null {
  const changed = sql.exec(`UPDATE fb_boards SET name = ?, description = ?, is_public = ?, accepts_posts = ? WHERE product_id = ? AND id = ? RETURNING id`,
    input.name, input.description, Number(input.isPublic), Number(input.acceptsPosts), productId, id).toArray().length
  return changed ? getBoard(sql, productId, id) : null
}

/** Deletes an empty board. A board that still has posts (merged ones too) is refused: staff move them first. */
export function deleteBoard(sql: SqlStorage, productId: number, id: number): 'deleted' | 'missing' | 'has-posts' {
  if (!getBoard(sql, productId, id)) return 'missing'
  if (sql.exec('SELECT 1 FROM fb_posts WHERE board_id = ? LIMIT 1', id).toArray().length) return 'has-posts'
  sql.exec('DELETE FROM fb_boards WHERE product_id = ? AND id = ?', productId, id)
  return 'deleted'
}

/** Sets the order of a product's boards; `ids` must be exactly its boards. */
export function orderBoards(storage: Storage, productId: number, ids: number[]): Board[] | null {
  const boards = listBoards(storage.sql, productId)
  if (!boards) return null
  const current = boards.map(board => board.id).sort((a, b) => a - b)
  const given = [...ids].sort((a, b) => a - b)
  if (current.length !== given.length || current.some((id, index) => id !== given[index])) return null
  storage.transactionSync(() => ids.forEach((id, index) => storage.sql.exec('UPDATE fb_boards SET position = ? WHERE product_id = ? AND id = ?', index + 1, productId, id)))
  return listBoards(storage.sql, productId)
}
