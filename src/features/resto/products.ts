import { parseProductForm, type MenuEntry, type Product, type ProductFormData, type RestoError } from './contract'
import { atomically } from './atomic'
import { createProductInside, productsOf, setModifiersInside, updateProductInside } from './catalog'
import { menuEntryInside } from './menu'
import { authorize, notFound } from './scope'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

// The one product form (SPEC "Administration and menu", rev 2): the product, its extra choices, and where it sells
// at what price, saved in one transaction. Each part goes through the same rules and audit as its own screen does;
// any failure (a station of another outlet, an invalid price) leaves nothing written.

type EntryRow = { outlet_id: number; price: number; published: number; available: number; station_id: number | null; skip_kitchen: number }
const entryOf = (r: EntryRow): MenuEntry => ({ price: r.price, published: r.published === 1, available: r.available === 1, stationId: r.station_id, skipKitchen: r.skip_kitchen === 1 })

/** What the form needs: the product (or null for `productId` null) and every outlet of the company with its stations and entry. Company admins. */
export function productForm(sql: SqlStorage, userId: number, companyId: number, productId: number | null): ProductFormData | RestoError {
  const scope = authorize(sql, userId, { companyId }, 'company_admin')
  if ('error' in scope) return scope
  const product = productId === null ? null : productsOf(sql, companyId, productId)[0] ?? null
  if (productId !== null && !product) return notFound
  const outlets = sql.exec<{ id: number; code: string; name: string; active: number }>('SELECT id, code, name, active FROM resto_outlets WHERE company_id = ? ORDER BY id', companyId).toArray()
  const stations = sql.exec<{ id: number; outlet_id: number; name: string; active: number }>(
    'SELECT s.id, s.outlet_id, s.name, s.active FROM resto_stations s JOIN resto_outlets o ON o.id = s.outlet_id WHERE o.company_id = ? ORDER BY s.name, s.id', companyId).toArray()
  const entries = productId === null ? [] : sql.exec<EntryRow>('SELECT outlet_id, price, published, available, station_id, skip_kitchen FROM resto_menu_items WHERE product_id = ? AND company_id = ?', productId, companyId).toArray()
  return {
    product,
    outlets: outlets.map(o => {
      const entry = entries.find(e => e.outlet_id === o.id)
      return { id: o.id, code: o.code, name: o.name, active: o.active === 1, stations: stations.filter(s => s.outlet_id === o.id).map(s => ({ id: s.id, name: s.name, active: s.active === 1 })), entry: entry ? entryOf(entry) : null }
    }),
  }
}

/**
 * Saves the form: creates or updates the product, replaces its extra choices, and for each outlet listed publishes it
 * with that outlet's price and kitchen, or withdraws it (an outlet unchecked that never sold it gets no entry). All or nothing.
 */
export function saveProduct(storage: Storage, userId: number, companyId: number, value: unknown): { product: Product } | RestoError {
  const input = parseProductForm(value)
  if (!input) return { error: 'Isi nama produk, harga untuk setiap outlet yang menjualnya (rupiah bulat), dan pilihan yang valid.', status: 400 }
  return atomically(storage, () => {
    const sql = storage.sql
    const scope = authorize(sql, userId, { companyId }, 'company_admin')
    if ('error' in scope) return scope
    const saved = input.productId === null
      ? createProductInside(sql, companyId, userId, input.product)
      : updateProductInside(sql, companyId, userId, input.productId, input.product)
    if ('error' in saved) return saved
    const productId = saved.product.id
    const choices = setModifiersInside(sql, companyId, userId, productId, input.modifiers)
    if ('error' in choices) return choices
    for (const o of input.outlets) {
      if (!sql.exec('SELECT 1 FROM resto_outlets WHERE id = ? AND company_id = ?', o.outletId, companyId).toArray().length) return notFound
      const at = { ...scope, outletId: o.outletId }
      const had = sql.exec<{ published: number }>('SELECT published FROM resto_menu_items WHERE outlet_id = ? AND product_id = ?', o.outletId, productId).toArray()[0]
      const result = o.sell
        ? menuEntryInside(sql, at, userId, o.outletId, productId, { price: o.price!, published: true, available: o.available, skipKitchen: o.skipKitchen, ...(o.skipKitchen ? {} : { stationId: o.stationId }) })
        : had?.published ? menuEntryInside(sql, at, userId, o.outletId, productId, { published: false }) : null
      if (result && 'error' in result) return result
    }
    return { product: productsOf(sql, companyId, productId)[0] }
  })
}
