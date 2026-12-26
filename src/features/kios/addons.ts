// Add-ons in the database (SPEC 18). Runs only inside the Durable Object. Orders point at an add-on's id, so saving a
// product keeps the ids; an add-on that was ordered is only marked removed, and its buyers keep its files.
import type { Addon, AddonOffer, OrderAddon } from './addon'
import type { ProductFile } from './files'

type FileRow = { addon_id: number; kind: 'upload' | 'link'; name: string; file_key: string | null; url: string | null; size: number | null }

/** The add-ons on sale with a product, as the checkout shows them. */
export const offersOf = (sql: SqlStorage, productId: number): AddonOffer[] =>
  sql.exec<AddonOffer>('SELECT id, name, description, price FROM kios_product_addons WHERE product_id = ? AND removed_at IS NULL ORDER BY position, id', productId).toArray()

/** The add-ons on sale with a product, with their files, for the form. */
export function addonsOf(sql: SqlStorage, productId: number): Addon[] {
  const offers = offersOf(sql, productId)
  if (!offers.length) return []
  const files = sql.exec<FileRow>(`SELECT addon_id, kind, name, file_key, url, size FROM kios_addon_files
    WHERE addon_id IN (SELECT value FROM json_each(?)) ORDER BY addon_id, position`, JSON.stringify(offers.map((o) => o.id))).toArray()
  const fileOf = (f: FileRow): ProductFile => (f.kind === 'upload' ? { kind: 'upload', name: f.name, key: f.file_key!, size: f.size! } : { kind: 'link', name: f.name, url: f.url! })
  return offers.map((o) => ({ ...o, files: files.filter((f) => f.addon_id === o.id).map(fileOf) }))
}

function writeFiles(sql: SqlStorage, addonId: number, files: ProductFile[]) {
  sql.exec('DELETE FROM kios_addon_files WHERE addon_id = ?', addonId)
  files.forEach((f, position) => sql.exec('INSERT INTO kios_addon_files (addon_id, position, kind, name, file_key, url, size) VALUES (?, ?, ?, ?, ?, ?, ?)',
    addonId, position, f.kind, f.name, f.kind === 'upload' ? f.key : null, f.kind === 'link' ? f.url : null, f.kind === 'upload' ? f.size : null))
}

/** Saves the form's add-ons in their order: changes those the product has, adds the new ones, and removes the rest. */
export function saveAddons(sql: SqlStorage, productId: number, addons: Addon[], now = Date.now()) {
  const before = addonsOf(sql, productId)
  const kept = new Set<number>()
  addons.forEach((a, position) => {
    const old = a.id === null || kept.has(a.id) ? undefined : before.find((b) => b.id === a.id)
    if (old) {
      kept.add(old.id!)
      sql.exec('UPDATE kios_product_addons SET position = ?, name = ?, description = ?, price = ? WHERE id = ?', position, a.name, a.description, a.price, old.id)
      if (JSON.stringify(old.files) !== JSON.stringify(a.files)) writeFiles(sql, old.id!, a.files)
    } else {
      const { id } = sql.exec<{ id: number }>('INSERT INTO kios_product_addons (product_id, position, name, description, price) VALUES (?, ?, ?, ?, ?) RETURNING id',
        productId, position, a.name, a.description, a.price).one()
      writeFiles(sql, id, a.files)
    }
  })
  for (const { id } of before) {
    if (kept.has(id!)) continue
    if (sql.exec('SELECT 1 FROM kios_order_addons WHERE addon_id = ? LIMIT 1', id).toArray().length) sql.exec('UPDATE kios_product_addons SET removed_at = ? WHERE id = ?', now, id)
    else sql.exec('DELETE FROM kios_product_addons WHERE id = ?', id)
  }
}

/** The add-ons of an order, with the names and prices of that moment. */
export const orderAddons = (sql: SqlStorage, orderId: number): OrderAddon[] =>
  sql.exec<OrderAddon>('SELECT name, price FROM kios_order_addons WHERE order_id = ? ORDER BY addon_id', orderId).toArray()
