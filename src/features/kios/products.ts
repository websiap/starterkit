// Digital products (SPEC 5, 7): SQL behind the product form, the product block's menu, and the product page.
// Runs only inside the Durable Object. The input arrives read by `parseProduct` in the route.
import type { AddonOffer } from './addon'
import { addonsOf, offersOf, saveAddons } from './addons'
import type { Block, Written } from './contract'
import { imagesIn, plainToHtml } from './description'
import type { ProductFile } from './files'
import { flashOf, saveFlash, stopFlash } from './flashes'
import { toBlock, unusedKeys } from './pages'
import type { Product, ProductCard, ProductInput, Question } from './product'
import { REVIEW_LIMITS, type PublicReview } from './review'
import { shownReviews } from './reviews'

type ProductRow = {
  id: number; code: string; title: string; description: string; image_key: string | null; price_type: 'fixed' | 'pwyw'
  price: number; compare_price: number | null; min_price: number; suggested_price: number; stock: number | null
  max_per_order: number | null; button_label: string; layout: Product['layout']; ask_name: Product['askName']; ask_phone: Product['askPhone']
  questions: string; success_message: string; deleted_at: number | null; addon_required: number; description_html: string | null; import_notes: string | null
  show_reviews: number; review_count: number; review_sum: number; show_sold: number; sold_count: number; video_url: string
}
type FileRow = { kind: 'upload' | 'link'; name: string; file_key: string | null; url: string | null; size: number | null }

const COLUMNS = `id, code, title, description, image_key, price_type, price, compare_price, min_price, suggested_price, stock,
  max_per_order, button_label, layout, ask_name, ask_phone, questions, success_message, deleted_at, addon_required, description_html, import_notes, show_reviews, review_count, review_sum, show_sold, sold_count, video_url`

const row = (sql: SqlStorage, where: string, value: unknown) => sql.exec<ProductRow>(`SELECT ${COLUMNS} FROM kios_products WHERE ${where}`, value).toArray()[0]

export function filesOf(sql: SqlStorage, productId: number): ProductFile[] {
  return sql.exec<FileRow>('SELECT kind, name, file_key, url, size FROM kios_product_files WHERE product_id = ? ORDER BY position', productId).toArray()
    .map((f) => (f.kind === 'upload' ? { kind: 'upload', name: f.name, key: f.file_key!, size: f.size! } : { kind: 'link', name: f.name, url: f.url! }))
}

/** The description as HTML; one from version 1 is plain text and never read as HTML (TC-58). */
const htmlOf = (r: ProductRow) => r.description_html ?? plainToHtml(r.description)

const cardOf = (sql: SqlStorage, r: ProductRow): ProductCard => ({
  code: r.code, title: r.title, imageKey: r.image_key ?? '', priceType: r.price_type, price: r.price, comparePrice: r.compare_price,
  minPrice: r.min_price, stock: r.stock, layout: r.layout, flash: flashOf(sql, r.id),
  reviews: r.show_reviews && r.review_count ? { count: r.review_count, sum: r.review_sum } : null,
  sold: r.show_sold && r.sold_count ? r.sold_count : null,
})

function productOf(sql: SqlStorage, r: ProductRow): Product & { blockId: number | null; pageId: number | null } {
  const block = sql.exec<{ id: number; page_id: number; show_from: number | null; show_until: number | null }>(
    'SELECT id, page_id, show_from, show_until FROM kios_blocks WHERE product_id = ?', r.id).toArray()[0]
  return {
    ...cardOf(sql, r), id: r.id, description: htmlOf(r), videoUrl: r.video_url, suggestedPrice: r.suggested_price, maxPerOrder: r.max_per_order,
    buttonLabel: r.button_label, successMessage: r.success_message, askName: r.ask_name, askPhone: r.ask_phone,
    questions: JSON.parse(r.questions) as Question[], files: filesOf(sql, r.id), addons: addonsOf(sql, r.id), addonRequired: r.addon_required === 1, showReviews: r.show_reviews === 1, showSold: r.show_sold === 1, deleted: r.deleted_at !== null,
    importNotes: r.import_notes === null ? null : JSON.parse(r.import_notes) as string[],
    showFrom: block?.show_from ?? null, showUntil: block?.show_until ?? null, blockId: block?.id ?? null, pageId: block?.page_id ?? null,
  }
}

/** A product for the editor, with its block. Null: no such product, or a deleted one. */
export function getProduct(sql: SqlStorage, id: number) {
  const r = row(sql, 'id = ? AND deleted_at IS NULL', id)
  return r ? productOf(sql, r) : null
}

const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789'
/** A new product code: 12 random `a-z0-9`, unique. */
function newCode(sql: SqlStorage): string {
  for (;;) {
    const code = [...crypto.getRandomValues(new Uint8Array(12))].map((b) => ALPHABET[b % 36]).join('')
    if (!sql.exec('SELECT 1 FROM kios_products WHERE code = ?', code).toArray().length) return code
  }
}

function writeFiles(sql: SqlStorage, productId: number, files: ProductFile[]) {
  sql.exec('DELETE FROM kios_product_files WHERE product_id = ?', productId)
  files.forEach((f, position) => sql.exec('INSERT INTO kios_product_files (product_id, position, kind, name, file_key, url, size) VALUES (?, ?, ?, ?, ?, ?, ?)',
    productId, position, f.kind, f.name, f.kind === 'upload' ? f.key : null, f.kind === 'link' ? f.url : null, f.kind === 'upload' ? f.size : null))
}

const fields = (p: ProductInput) => [p.title, p.description, p.imageKey || null, p.priceType, p.price, p.comparePrice, p.minPrice, p.suggestedPrice,
  p.stock, p.maxPerOrder, p.buttonLabel, p.layout, p.askName, p.askPhone, JSON.stringify(p.questions), p.successMessage, p.addonRequired ? 1 : 0, p.showReviews ? 1 : 0, p.showSold ? 1 : 0, p.videoUrl] as const
const SET = `title = ?, description_html = ?, image_key = ?, price_type = ?, price = ?, compare_price = ?, min_price = ?, suggested_price = ?,
  stock = ?, max_per_order = ?, button_label = ?, layout = ?, ask_name = ?, ask_phone = ?, questions = ?, success_message = ?, addon_required = ?, show_reviews = ?, show_sold = ?, video_url = ?`

const keysOf = (p: Pick<Product, 'imageKey' | 'files' | 'addons' | 'description'>) => [p.imageKey, ...imagesIn(p.description), ...[...p.files, ...p.addons.flatMap((a) => a.files)].map((f) => (f.kind === 'upload' ? f.key : ''))].filter(Boolean)

/** Adds a product and its block at the end of a page. Null: no such page. */
export function addProduct(sql: SqlStorage, pageId: number, input: ProductInput): Written<{ product: Product; block: Block }> | null {
  if (!sql.exec('SELECT 1 FROM kios_pages WHERE id = ?', pageId).toArray().length) return null
  const code = newCode(sql)
  const { id } = sql.exec<{ id: number }>(`INSERT INTO kios_products (code, title, description_html, image_key, price_type, price, compare_price, min_price,
    suggested_price, stock, max_per_order, button_label, layout, ask_name, ask_phone, questions, success_message, addon_required, show_reviews, show_sold, video_url)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`, code, ...fields(input)).one()
  writeFiles(sql, id, input.files)
  saveFlash(sql, id, input.flash)
  saveAddons(sql, id, input.addons)
  const position = sql.exec<{ p: number }>('SELECT coalesce(max(position), -1) + 1 AS p FROM kios_blocks WHERE page_id = ?', pageId).one().p
  const block = sql.exec<Parameters<typeof toBlock>[0]>(`INSERT INTO kios_blocks (page_id, type, position, show_from, show_until, product_id)
    VALUES (?, 'product', ?, ?, ?, ?) RETURNING id, page_id, type, position, visible, highlight, wiggle, show_from, show_until, data, product_id`,
    pageId, position, input.showFrom, input.showUntil, id).one()
  return { ok: true, value: { product: getProduct(sql, id)!, block: toBlock(block) }, unusedKeys: [] }
}

/** What an import made: the product, and what is left to do by hand (null once its form was saved). */
export type Imported = { productId: number; title: string; notes: string[] | null }

/** What was imported before from `ref` (`lynk:<block_id>`) and not deleted since, or null. */
export function imported(sql: SqlStorage, ref: string): Imported | null {
  const r = row(sql, 'source_ref = ? AND deleted_at IS NULL', ref)
  return r ? { productId: r.id, title: r.title, notes: r.import_notes === null ? null : JSON.parse(r.import_notes) as string[] } : null
}
export const importedRefs = (sql: SqlStorage) =>
  sql.exec<{ source_ref: string }>('SELECT source_ref FROM kios_products WHERE source_ref IS NOT NULL AND deleted_at IS NULL').toArray().map((r) => r.source_ref)

/** Adds an imported product with its block hidden, once per `ref` (TC-51). Null: no such page. */
export function importProduct(sql: SqlStorage, pageId: number, ref: string, input: ProductInput, notes: string[]): Written<Imported> | null {
  const before = imported(sql, ref)
  if (before) return { ok: true, value: before, unusedKeys: unusedKeys(sql, keysOf(input)) }
  const added = addProduct(sql, pageId, input)
  if (!added?.ok) return added
  const { product, block } = added.value
  sql.exec('UPDATE kios_products SET source_ref = ?, import_notes = ? WHERE id = ?', ref, JSON.stringify(notes), product.id)
  sql.exec('UPDATE kios_blocks SET visible = 0 WHERE id = ?', block.id)
  return { ok: true, value: { productId: product.id, title: product.title, notes }, unusedKeys: [] }
}

/** Changes a product and its block's show window. Null: no such product, or a deleted one. */
export function updateProduct(sql: SqlStorage, id: number, input: ProductInput): Written<Product> | null {
  const before = getProduct(sql, id)
  if (!before) return null
  sql.exec(`UPDATE kios_products SET ${SET}, import_notes = NULL, updated_at = ? WHERE id = ?`, ...fields(input), Date.now(), id)
  writeFiles(sql, id, input.files)
  saveFlash(sql, id, input.flash)
  saveAddons(sql, id, input.addons)
  sql.exec('UPDATE kios_blocks SET show_from = ?, show_until = ?, updated_at = ? WHERE product_id = ?', input.showFrom, input.showUntil, Date.now(), id)
  return { ok: true, value: getProduct(sql, id)!, unusedKeys: unusedKeys(sql, keysOf(before)) }
}

/** "Hentikan flash sale": the product with its selling price back. Null: no such product; false: no sale to stop. */
export function stopProductFlash(sql: SqlStorage, id: number): Product | false | null {
  if (!getProduct(sql, id)) return null
  return stopFlash(sql, id) ? getProduct(sql, id) : false
}

/** Duplicating a product block makes a new product: new code, same fields, files, and add-ons, stock copied (SPEC 5), no flash sale (SPEC 17), nothing sold yet (SPEC 26). */
export function duplicateProduct(sql: SqlStorage, productId: number): number {
  const { id } = sql.exec<{ id: number }>(`INSERT INTO kios_products (code, title, description_html, image_key, price_type, price, compare_price, min_price,
    suggested_price, stock, max_per_order, button_label, layout, ask_name, ask_phone, questions, success_message, addon_required, import_notes, show_reviews, show_sold, video_url)
    SELECT ?, substr(title || ' (salinan)', 1, 100), description_html, image_key, price_type, price, compare_price, min_price, suggested_price, stock,
      max_per_order, button_label, layout, ask_name, ask_phone, questions, success_message, addon_required, import_notes, show_reviews, show_sold, video_url FROM kios_products WHERE id = ? RETURNING id`,
  newCode(sql), productId).one()
  sql.exec('UPDATE kios_products SET description = (SELECT description FROM kios_products WHERE id = ?) WHERE id = ?', productId, id)
  sql.exec(`INSERT INTO kios_product_files (product_id, position, kind, name, file_key, url, size)
    SELECT ?, position, kind, name, file_key, url, size FROM kios_product_files WHERE product_id = ?`, id, productId)
  saveAddons(sql, id, addonsOf(sql, productId).map((a) => ({ ...a, id: null })))
  return id
}

/** Deleting a product block deletes its product softly: orders and buyers' access stay, the files stay in R2. */
export function softDeleteProduct(sql: SqlStorage, productId: number) {
  sql.exec('UPDATE kios_products SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL', Date.now(), Date.now(), productId)
}

/** The product cards of a page's product blocks, by product id (storefront). */
export function cardsOf(sql: SqlStorage, productIds: number[]): Map<number, ProductCard> {
  const cards = new Map<number, ProductCard>()
  for (const id of productIds) {
    const r = row(sql, 'id = ? AND deleted_at IS NULL', id)
    if (r) cards.set(id, cardOf(sql, r))
  }
  return cards
}

/**
 * The product page's data (SPEC 4): the product as a visitor sees it, and what decides whether it shows: deleted,
 * its block hidden, its page hidden, and the block's window (applied when rendering, since this is cached).
 */
export type ProductPage = ProductCard & Pick<Product, 'description' | 'videoUrl' | 'buttonLabel' | 'suggestedPrice' | 'maxPerOrder' | 'askName' | 'askPhone' | 'questions' | 'addonRequired' | 'showReviews'> & {
  latest: PublicReview[]; addons: AddonOffer[]; id: number; showFrom: number | null; showUntil: number | null
}

export function productPage(sql: SqlStorage, code: string): ProductPage | null {
  const r = row(sql, 'code = ? AND deleted_at IS NULL', code)
  if (!r) return null
  const block = sql.exec<{ show_from: number | null; show_until: number | null }>(
    `SELECT b.show_from, b.show_until FROM kios_blocks b JOIN kios_pages g ON g.id = b.page_id
     WHERE b.product_id = ? AND b.visible = 1 AND g.visible = 1`, r.id).toArray()[0]
  if (!block) return null
  return { ...cardOf(sql, r), id: r.id, description: htmlOf(r), videoUrl: r.video_url, buttonLabel: r.button_label, suggestedPrice: r.suggested_price, maxPerOrder: r.max_per_order,
    askName: r.ask_name, askPhone: r.ask_phone, questions: JSON.parse(r.questions) as Question[], showFrom: block.show_from, showUntil: block.show_until,
    addons: offersOf(sql, r.id), addonRequired: r.addon_required === 1, showReviews: r.show_reviews === 1,
    latest: r.show_reviews && r.review_count ? shownReviews(sql, r.id, REVIEW_LIMITS.latest, null).items : [] }
}
