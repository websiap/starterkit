// Pages and blocks: the SQL and rules behind /admin/halaman (SPEC 5). Runs only inside the Durable Object.
// The block data arrives already read by `readBlockData` (blocks.ts) in the route; positions and pages are checked here.
import { getSetting } from '@/features/settings/server'
import { imagesIn } from './description'
import { priceText } from './product'
import { duplicateProduct, softDeleteProduct } from './products'
import { LIMITS, MESSAGES, type Block, type BlockAction, type BlockInput, type BlockType, type Editor, type Page, type TextBlockData, type Written } from './contract'

type PageRow = { id: number; slug: string; title: string; position: number; visible: number; home: number }
type BlockRow = {
  id: number; page_id: number; type: BlockType; position: number; visible: number; highlight: number; wiggle: number
  show_from: number | null; show_until: number | null; data: string; product_id: number | null
}

const PAGE_COLUMNS = 'id, slug, title, position, visible, home'
const BLOCK_COLUMNS = 'id, page_id, type, position, visible, highlight, wiggle, show_from, show_until, data, product_id'

const toPage = (r: PageRow): Page => ({ id: r.id, slug: r.slug, title: r.title, position: r.position, visible: r.visible === 1, home: r.home === 1 })
export const toBlock = (r: BlockRow): Block => ({
  id: r.id, pageId: r.page_id, type: r.type, position: r.position, visible: r.visible === 1, highlight: r.highlight === 1,
  wiggle: r.wiggle === 1, showFrom: r.show_from, showUntil: r.show_until, data: JSON.parse(r.data) as Record<string, unknown>, productId: r.product_id,
})

const TOGGLES = ['visible', 'highlight', 'wiggle'] as const
const fail = (error: string) => ({ ok: false, error }) as const
const done = <T>(value: T, unusedKeys: string[] = []): Written<T> => ({ ok: true, value, unusedKeys })

const pageRow = (sql: SqlStorage, id: number) => sql.exec<PageRow>(`SELECT ${PAGE_COLUMNS} FROM kios_pages WHERE id = ?`, id).toArray()[0]
const blockRow = (sql: SqlStorage, id: number) => sql.exec<BlockRow>(`SELECT ${BLOCK_COLUMNS} FROM kios_blocks WHERE id = ?`, id).toArray()[0]

export function editor(sql: SqlStorage): Editor {
  return {
    pages: sql.exec<PageRow>(`SELECT ${PAGE_COLUMNS} FROM kios_pages ORDER BY position, id`).toArray().map(toPage),
    blocks: sql.exec<BlockRow>(`SELECT ${BLOCK_COLUMNS} FROM kios_blocks ORDER BY page_id, position, id`).toArray().map(toBlock),
    products: Object.fromEntries(sql.exec<{ id: number; title: string; code: string; price_type: 'fixed' | 'pwyw'; price: number; min_price: number; unfinished: number }>(
      'SELECT id, title, code, price_type, price, min_price, import_notes IS NOT NULL AS unfinished FROM kios_products WHERE deleted_at IS NULL').toArray()
      .map((p) => [p.id, { title: p.title, code: p.code, price: priceText({ priceType: p.price_type, price: p.price, minPrice: p.min_price }), unfinished: p.unfinished === 1 }])),
    zone: getSetting(sql, 'kios.timezone'),
  }
}

/** A page's address part from its title: lower case ASCII words joined by `-` (`Kelas Online` → `kelas-online`). */
export function slugify(value: string): string {
  return value.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    .slice(0, LIMITS.slug).replace(/-+$/, '')
}

function pageTitle(value: unknown): { ok: true; value: string } | { ok: false; error: string } {
  const title = typeof value === 'string' ? value.trim() : ''
  if (!title) return fail(MESSAGES.pageTitleRequired)
  if (title.length > LIMITS.pageTitle) return fail(MESSAGES.pageTitleTooLong)
  return { ok: true, value: title }
}

export function createPage(sql: SqlStorage, rawTitle: unknown): Written<Page> {
  const title = pageTitle(rawTitle)
  if (!title.ok) return title
  const count = sql.exec<{ n: number }>('SELECT count(*) AS n FROM kios_pages').one().n
  if (count >= LIMITS.pages) return fail(MESSAGES.pages)
  const base = slugify(title.value) || 'halaman'
  let slug = base
  for (let n = 2; sql.exec('SELECT 1 FROM kios_pages WHERE slug = ?', slug).toArray().length; n++) slug = `${base.slice(0, LIMITS.slug - 4)}-${n}`
  const position = sql.exec<{ p: number }>('SELECT coalesce(max(position), -1) + 1 AS p FROM kios_pages').one().p
  const row = sql.exec<PageRow>(`INSERT INTO kios_pages (slug, title, position) VALUES (?, ?, ?) RETURNING ${PAGE_COLUMNS}`, slug, title.value, position).one()
  return done(toPage(row))
}

/** Renames a page or shows/hides it. The address (slug) stays, so shared links keep working. Null: no such page. */
export function updatePage(sql: SqlStorage, id: number, changes: { title?: unknown; visible?: unknown }): Written<Page> | null {
  const page = pageRow(sql, id)
  if (!page) return null
  let title = page.title
  if (changes.title !== undefined) {
    const read = pageTitle(changes.title)
    if (!read.ok) return read
    title = read.value
  }
  let visible = page.visible
  if (changes.visible !== undefined) {
    if (typeof changes.visible !== 'boolean') return fail(MESSAGES.homeHidden)
    if (page.home && !changes.visible) return fail(MESSAGES.homeHidden)
    visible = changes.visible ? 1 : 0
  }
  const row = sql.exec<PageRow>(`UPDATE kios_pages SET title = ?, visible = ? WHERE id = ? RETURNING ${PAGE_COLUMNS}`, title, visible, id).one()
  return done(toPage(row))
}

/** Deletes a page and its blocks. The home page stays. Null: no such page. */
export function deletePage(sql: SqlStorage, id: number): Written<true> | null {
  const page = pageRow(sql, id)
  if (!page) return null
  if (page.home) return fail(MESSAGES.homeDeleted)
  // Deleting a page deletes its products softly, like deleting their blocks (SPEC 5).
  for (const { product_id } of sql.exec<{ product_id: number }>('SELECT product_id FROM kios_blocks WHERE page_id = ? AND product_id IS NOT NULL', id).toArray())
    softDeleteProduct(sql, product_id)
  const keys = sql.exec<BlockRow>(`SELECT ${BLOCK_COLUMNS} FROM kios_blocks WHERE page_id = ?`, id).toArray().flatMap((r) => imageKeys(JSON.parse(r.data)))
  sql.exec('DELETE FROM kios_blocks WHERE page_id = ?', id)
  sql.exec('DELETE FROM kios_pages WHERE id = ?', id)
  return done(true as const, unusedKeys(sql, keys))
}

/** The R2 image keys a block's data points at. */
export function imageKeys(data: Record<string, unknown>): string[] {
  return [data.imageKey, data.thumbnailKey, ...(typeof data.html === 'string' ? imagesIn(data.html) : [])].filter((k): k is string => typeof k === 'string' && k !== '')
}

/** Of `keys`, those no block, product, add-on, or profile uses any more (duplicated blocks share an image). */
export function unusedKeys(sql: SqlStorage, keys: string[]): string[] {
  return [...new Set(keys)].filter((key) => !sql.exec(
    `SELECT 1 FROM kios_blocks WHERE json_extract(data, '$.imageKey') = ?1 OR json_extract(data, '$.thumbnailKey') = ?1 OR instr(json_extract(data, '$.html'), ?1)
     UNION ALL SELECT 1 FROM kios_profile WHERE avatar_key = ?1 OR banner_key = ?1 OR json_extract(theme, '$.bgImageKey') = ?1
     UNION ALL SELECT 1 FROM kios_products WHERE image_key = ?1 OR instr(description_html, ?1)
     UNION ALL SELECT 1 FROM kios_product_files WHERE file_key = ?1
     UNION ALL SELECT 1 FROM kios_addon_files WHERE file_key = ?1 LIMIT 1`, key).toArray().length)
}

/** Adds a basic block at the end of a page. Null: no such page. */
export function addBlock(sql: SqlStorage, pageId: number, input: BlockInput): Written<Block> | null {
  if (!pageRow(sql, pageId)) return null
  const position = sql.exec<{ p: number }>('SELECT coalesce(max(position), -1) + 1 AS p FROM kios_blocks WHERE page_id = ?', pageId).one().p
  const row = sql.exec<BlockRow>(
    `INSERT INTO kios_blocks (page_id, type, position, show_from, show_until, data) VALUES (?, ?, ?, ?, ?, ?) RETURNING ${BLOCK_COLUMNS}`,
    pageId, input.type, position, input.showFrom, input.showUntil, JSON.stringify(input.data)).one()
  return done(toBlock(row))
}

/** A text block's HTML. Null: no such block, or a block of another type. */
export function blockHtml(sql: SqlStorage, id: number): string | null {
  const block = blockRow(sql, id)
  return block?.type === 'text' ? (JSON.parse(block.data) as TextBlockData).html : null
}

/** Changes a basic block's data and show window; its type stays. Null: no such block, or a block of another type. */
export function updateBlock(sql: SqlStorage, id: number, input: BlockInput): Written<Block> | null {
  const block = blockRow(sql, id)
  if (!block || block.type !== input.type) return null
  const before = imageKeys(JSON.parse(block.data))
  const row = sql.exec<BlockRow>(
    `UPDATE kios_blocks SET data = ?, show_from = ?, show_until = ?, updated_at = ? WHERE id = ? RETURNING ${BLOCK_COLUMNS}`,
    JSON.stringify(input.data), input.showFrom, input.showUntil, Date.now(), id).one()
  return done(toBlock(row), unusedKeys(sql, before))
}

/** The block menu: show/hide, highlight, wiggle, duplicate, move to another page. Null: no such block or page. */
export function blockAction(sql: SqlStorage, id: number, action: BlockAction): Written<Block> | null {
  const block = blockRow(sql, id)
  if (!block) return null
  const end = (pageId: number) => sql.exec<{ p: number }>('SELECT coalesce(max(position), -1) + 1 AS p FROM kios_blocks WHERE page_id = ?', pageId).one().p
  switch (action.kind) {
    case 'toggle': {
      // The field is written into the SQL: only these three.
      if (!TOGGLES.includes(action.field)) return null
      // An imported product may still be without its files (SPEC 21).
      if (action.field === 'visible' && !block.visible && block.product_id !== null && !sql.exec('SELECT 1 FROM kios_product_files WHERE product_id = ? LIMIT 1', block.product_id).toArray().length)
        return fail(MESSAGES.productUnfinished)
      const row = sql.exec<BlockRow>(`UPDATE kios_blocks SET ${action.field} = 1 - ${action.field}, updated_at = ? WHERE id = ? RETURNING ${BLOCK_COLUMNS}`, Date.now(), id).one()
      return done(toBlock(row))
    }
    case 'duplicate': {
      // A product block's copy is a new product with a new code (SPEC 5).
      const productId = block.product_id === null ? null : duplicateProduct(sql, block.product_id)
      // The copy goes right below the original.
      sql.exec('UPDATE kios_blocks SET position = position + 1 WHERE page_id = ? AND position > ?', block.page_id, block.position)
      const row = sql.exec<BlockRow>(
        `INSERT INTO kios_blocks (page_id, type, position, visible, highlight, wiggle, show_from, show_until, data, product_id)
         SELECT page_id, type, position + 1, visible, highlight, wiggle, show_from, show_until, data, ? FROM kios_blocks WHERE id = ? RETURNING ${BLOCK_COLUMNS}`, productId, id).one()
      return done(toBlock(row))
    }
    case 'move': {
      if (!pageRow(sql, action.pageId)) return null
      if (action.pageId === block.page_id) return fail(MESSAGES.samePage)
      const row = sql.exec<BlockRow>(`UPDATE kios_blocks SET page_id = ?, position = ?, updated_at = ? WHERE id = ? RETURNING ${BLOCK_COLUMNS}`,
        action.pageId, end(action.pageId), Date.now(), id).one()
      return done(toBlock(row))
    }
  }
}

/** Deletes a block. Null: no such block. */
export function deleteBlock(sql: SqlStorage, id: number): Written<true> | null {
  const block = blockRow(sql, id)
  if (!block) return null
  // Deleting a product block deletes its product softly (SPEC 5): its orders and buyers keep it.
  if (block.product_id !== null) softDeleteProduct(sql, block.product_id)
  sql.exec('DELETE FROM kios_blocks WHERE id = ?', id)
  return done(true as const, unusedKeys(sql, imageKeys(JSON.parse(block.data))))
}

/** Puts a page's blocks in the order given; `ids` must be exactly the page's blocks. Null: no such page. */
export function reorderBlocks(sql: SqlStorage, pageId: number, ids: number[]): Written<true> | null {
  if (!pageRow(sql, pageId)) return null
  const current = sql.exec<{ id: number }>('SELECT id FROM kios_blocks WHERE page_id = ?', pageId).toArray().map((r) => r.id)
  if (ids.length !== current.length || new Set(ids).size !== ids.length || !ids.every((id) => current.includes(id))) return fail(MESSAGES.order)
  ids.forEach((id, position) => sql.exec('UPDATE kios_blocks SET position = ? WHERE id = ?', position, id))
  return done(true as const)
}
