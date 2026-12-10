import { parseId, parseMenuEdit, parseOutletModifierEdit, type Access, type MenuEdit, type MenuEntry, type MenuProduct, type OutletModifier, type RestoError } from './contract'
import { writeAudit } from './audit'
import { productModifiers } from './catalog'
import { authorize, notFound } from './scope'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

// The menu of one outlet: which company products it sells, at what price, whether they are in stock, and which kitchen
// station (or none) prepares them. Modifiers are priced per outlet too. Nothing here touches another outlet's rows,
// and every product, modifier, and station id is looked up inside the company and outlet the user is authorized for.

const conflict = (error: string): RestoError => ({ error, status: 409 })

type EntryRow = { price: number; published: number; available: number; station_id: number | null; skip_kitchen: number }
const entry = (row: EntryRow): MenuEntry => ({ price: row.price, published: row.published === 1, available: row.available === 1, stationId: row.station_id, skipKitchen: row.skip_kitchen === 1 })

/** Every company product with this outlet's entry (null until the outlet first edits it). Cashiers read it; supervisors and admins write. */
export function listMenu(sql: SqlStorage, userId: number, outletId: number): { products: MenuProduct[] } | RestoError {
  const scope = authorize(sql, userId, { outletId }, 'cashier')
  if ('error' in scope) return scope
  const assigned = productModifiers(sql, scope.companyId)
  const rows = sql.exec<EntryRow & { product_id: number; name: string; category_id: number | null; category_name: string | null; product_active: number; has_entry: number | null }>(
    `SELECT p.id AS product_id, p.name, p.category_id, c.name AS category_name, p.active AS product_active,
        m.product_id AS has_entry, m.price, m.published, m.available, m.station_id, m.skip_kitchen
      FROM resto_products p
      LEFT JOIN resto_categories c ON c.id = p.category_id
      LEFT JOIN resto_menu_items m ON m.product_id = p.id AND m.outlet_id = ?
      WHERE p.company_id = ? ORDER BY p.name`, outletId, scope.companyId).toArray()
  return {
    products: rows.map(row => ({
      productId: row.product_id, name: row.name, categoryId: row.category_id, categoryName: row.category_name, productActive: row.product_active === 1,
      entry: row.has_entry === null ? null : entry(row), modifiers: assigned.get(row.product_id) ?? [],
    })),
  }
}

/**
 * Partial edit of one product's entry at this outlet. The first edit needs a price. Publishing needs an active
 * product and either an active station or skip-kitchen. Picking a station turns skip-kitchen off; skip-kitchen clears
 * the station. All checks run before the write, and each change is audited with old and new values.
 */
export function updateMenuEntry(storage: Storage, userId: number, outletId: number, productId: number, value: unknown): { entry: MenuEntry } | RestoError {
  const input = parseMenuEdit(value)
  if (!input) return { error: 'Perubahan menu tidak valid.', status: 400 }
  return storage.transactionSync(() => {
    const sql = storage.sql
    const scope = authorize(sql, userId, { outletId }, 'supervisor')
    if ('error' in scope) return scope
    return menuEntryInside(sql, scope, userId, outletId, productId, input)
  })
}

/** The entry change itself, inside a caller's transaction with `scope` authorized for the outlet (supervisor or company admin). */
export function menuEntryInside(sql: SqlStorage, scope: Access, userId: number, outletId: number, productId: number, input: MenuEdit): { entry: MenuEntry } | RestoError {
  const product = sql.exec<{ name: string; active: number }>('SELECT name, active FROM resto_products WHERE id = ? AND company_id = ?', productId, scope.companyId).toArray()[0]
  if (!product) return notFound
  const station = (id: number) => sql.exec<{ name: string; active: number }>('SELECT name, active FROM resto_stations WHERE id = ? AND outlet_id = ?', id, outletId).toArray()[0]
  if (input.stationId != null && !station(input.stationId)) return notFound
  const old = sql.exec<EntryRow>('SELECT price, published, available, station_id, skip_kitchen FROM resto_menu_items WHERE outlet_id = ? AND product_id = ?', outletId, productId).toArray()[0]
  const price = input.price ?? old?.price
  if (price === undefined) return { error: 'Harga wajib diisi saat pertama kali menu disimpan.', status: 400 }
  const skipKitchen = input.skipKitchen ?? (input.stationId != null ? false : old?.skip_kitchen === 1)
  const stationId = skipKitchen ? null : input.stationId !== undefined ? input.stationId : old?.station_id ?? null
  const published = input.published ?? old?.published === 1
  const available = input.available ?? (old ? old.available === 1 : true)
  const newlyPublished = published && old?.published !== 1
  if (newlyPublished && !product.active) return conflict('Produk ini diarsipkan dan tidak bisa diterbitkan.')
  if (published && (newlyPublished || input.stationId !== undefined || input.skipKitchen !== undefined)) {
    if (!skipKitchen && !(stationId !== null && station(stationId)?.active === 1)) return conflict('Pilih stasiun dapur yang aktif, atau centang lewati dapur, sebelum menerbitkan.')
  }
  sql.exec(`INSERT INTO resto_menu_items (outlet_id, product_id, company_id, price, published, available, station_id, skip_kitchen) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(outlet_id, product_id) DO UPDATE SET price = excluded.price, published = excluded.published, available = excluded.available, station_id = excluded.station_id, skip_kitchen = excluded.skip_kitchen`,
    outletId, productId, scope.companyId, price, published ? 1 : 0, available ? 1 : 0, stationId, skipKitchen ? 1 : 0)
  const audit = (action: string, detail: string) => writeAudit(sql, { companyId: scope.companyId, outletId, actorUserId: userId, entity: 'menu_item', entityId: String(productId), action, detail })
  if (price !== old?.price) audit('menu.price', `${product.name}: ${old ? `${old.price} → ${price}` : price}`)
  if (stationId !== (old?.station_id ?? null) || skipKitchen !== (old?.skip_kitchen === 1)) audit('menu.route', `${product.name}: ${skipKitchen ? 'lewati dapur' : stationId !== null ? station(stationId)!.name : 'belum ada stasiun'}`)
  if (published !== (old?.published === 1)) audit(published ? 'menu.publish' : 'menu.unpublish', product.name)
  if (available !== (old ? old.available === 1 : true)) audit(available ? 'menu.available' : 'menu.unavailable', product.name)
  return { entry: { price, published, available, stationId, skipKitchen } }
}

// ---- Modifiers offered by this outlet ----

/** Every company modifier with this outlet's price (null while the outlet does not offer it). */
export function listOutletModifiers(sql: SqlStorage, userId: number, outletId: number): { modifiers: OutletModifier[] } | RestoError {
  const scope = authorize(sql, userId, { outletId }, 'cashier')
  if ('error' in scope) return scope
  const rows = sql.exec<{ id: number; name: string; active: number; price: number | null; available: number | null }>(
    `SELECT m.id, m.name, m.active, o.price, o.available FROM resto_modifiers m
      LEFT JOIN resto_outlet_modifiers o ON o.modifier_id = m.id AND o.outlet_id = ?
      WHERE m.company_id = ? ORDER BY m.name`, outletId, scope.companyId).toArray()
  return { modifiers: rows.map(r => ({ modifierId: r.id, name: r.name, active: r.active === 1, price: r.price, available: r.available === 1 })) }
}

/** Sets this outlet's price and availability of a shared modifier. The first call needs a price and offers the modifier. */
export function updateOutletModifier(storage: Storage, userId: number, outletId: number, modifierId: number, value: unknown): { modifier: OutletModifier } | RestoError {
  const input = parseOutletModifierEdit(value)
  const id = parseId(modifierId)
  if (!input || id === null) return { error: 'Perubahan modifier tidak valid.', status: 400 }
  return storage.transactionSync(() => {
    const sql = storage.sql
    const scope = authorize(sql, userId, { outletId }, 'supervisor')
    if ('error' in scope) return scope
    const shared = sql.exec<{ name: string; active: number }>('SELECT name, active FROM resto_modifiers WHERE id = ? AND company_id = ?', id, scope.companyId).toArray()[0]
    if (!shared) return notFound
    const old = sql.exec<{ price: number; available: number }>('SELECT price, available FROM resto_outlet_modifiers WHERE outlet_id = ? AND modifier_id = ?', outletId, id).toArray()[0]
    const price = input.price ?? old?.price
    if (price === undefined) return { error: 'Harga wajib diisi saat modifier pertama kali ditawarkan.', status: 400 }
    const available = input.available ?? (old ? old.available === 1 : true)
    sql.exec(`INSERT INTO resto_outlet_modifiers (outlet_id, modifier_id, company_id, price, available) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(outlet_id, modifier_id) DO UPDATE SET price = excluded.price, available = excluded.available`, outletId, id, scope.companyId, price, available ? 1 : 0)
    const audit = (action: string, detail: string) => writeAudit(sql, { companyId: scope.companyId, outletId, actorUserId: userId, entity: 'outlet_modifier', entityId: String(id), action, detail })
    if (price !== old?.price) audit('menu.modifier_price', `${shared.name}: ${old ? `${old.price} → ${price}` : price}`)
    if (available !== (old ? old.available === 1 : true)) audit(available ? 'menu.modifier_available' : 'menu.modifier_unavailable', shared.name)
    return { modifier: { modifierId: id, name: shared.name, active: shared.active === 1, price, available } }
  })
}
