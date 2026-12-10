import {
  parseNamed, parseNamedEdit, parseNewProduct, parseProductEdit, parseProductModifiers,
  type Category, type Modifier, type Product, type ProductInput, type ProductModifier, type RestoError,
} from './contract'
import { writeAudit } from './audit'
import { authorize, notFound } from './scope'

type Storage = Pick<DurableObjectStorage, 'sql' | 'transactionSync'>

// The shared catalog of one company: categories, products, and modifiers, plus which modifiers a product offers.
// Only company admins manage it. Prices and kitchen routing are not here: they belong to each outlet's menu (menu.ts).
// Every id in a body is looked up inside the company in the URL, so another company's ids behave like unknown ones (404).

const conflict = (error: string): RestoError => ({ error, status: 409 })
type Row = { id: number; name: string; active: number }
const named = ({ id, name, active }: Row) => ({ id, name, active: active === 1 })

/** Categories and modifiers are both "a name, unique per company, archivable"; one factory serves both. */
function namedCatalog<K extends string, P extends string>(table: 'resto_categories' | 'resto_modifiers', entity: 'category' | 'modifier', singular: K, plural: P, label: string) {
  type One = Category | Modifier
  const bad = `Nama ${label} wajib diisi (maksimal 50 karakter).`
  const taken = `Nama ${label} sudah dipakai di perusahaan ini.`
  const nameTaken = (sql: SqlStorage, companyId: number, name: string, exceptId = 0) =>
    sql.exec(`SELECT 1 FROM ${table} WHERE company_id = ? AND name = ? AND id <> ?`, companyId, name, exceptId).toArray().length > 0
  return {
    list(sql: SqlStorage, userId: number, companyId: number): Record<P, One[]> | RestoError {
      const scope = authorize(sql, userId, { companyId }, 'company_admin')
      if ('error' in scope) return scope
      return { [plural]: sql.exec<Row>(`SELECT id, name, active FROM ${table} WHERE company_id = ? ORDER BY name`, companyId).toArray().map(named) } as Record<P, One[]>
    },
    create(storage: Storage, userId: number, companyId: number, value: unknown): Record<K, One> | RestoError {
      const input = parseNamed(value)
      if (!input) return { error: bad, status: 400 }
      return storage.transactionSync(() => {
        const scope = authorize(storage.sql, userId, { companyId }, 'company_admin')
        if ('error' in scope) return scope
        if (nameTaken(storage.sql, companyId, input.name)) return conflict(taken)
        const created = storage.sql.exec<Row>(`INSERT INTO ${table} (company_id, name) VALUES (?, ?) RETURNING id, name, active`, companyId, input.name).one()
        writeAudit(storage.sql, { companyId, actorUserId: userId, entity, entityId: String(created.id), action: `${entity}.create`, detail: input.name })
        return { [singular]: named(created) } as Record<K, One>
      })
    },
    update(storage: Storage, userId: number, companyId: number, id: number, value: unknown): Record<K, One> | RestoError {
      const input = parseNamedEdit(value)
      if (!input) return { error: 'Perubahan tidak valid.', status: 400 }
      return storage.transactionSync(() => {
        const sql = storage.sql
        const scope = authorize(sql, userId, { companyId }, 'company_admin')
        if ('error' in scope) return scope
        const current = sql.exec<Row>(`SELECT id, name, active FROM ${table} WHERE id = ? AND company_id = ?`, id, companyId).toArray()[0]
        if (!current) return notFound
        const name = input.name ?? current.name
        if (name.toLowerCase() !== current.name.toLowerCase() && nameTaken(sql, companyId, name, id)) return conflict(taken)
        const active = input.active === undefined ? current.active : input.active ? 1 : 0
        const updated = sql.exec<Row>(`UPDATE ${table} SET name = ?, active = ? WHERE id = ? RETURNING id, name, active`, name, active, id).one()
        const audit = (action: string, detail?: string) => writeAudit(sql, { companyId, actorUserId: userId, entity, entityId: String(id), action, detail })
        if (name !== current.name) audit(`${entity}.update`, `${current.name} → ${name}`)
        if (active !== current.active) audit(`${entity}.${active ? 'restore' : 'archive'}`, name)
        return { [singular]: named(updated) } as Record<K, One>
      })
    },
  }
}

const categories = namedCatalog('resto_categories', 'category', 'category', 'categories', 'kategori')
const modifiers = namedCatalog('resto_modifiers', 'modifier', 'modifier', 'modifiers', 'modifier')
export const listCategories = categories.list, createCategory = categories.create, updateCategory = categories.update
export const listModifiers = modifiers.list, createModifier = modifiers.create, updateModifier = modifiers.update

// ---- Products ----

type ProductRow = { id: number; name: string; description: string; category_id: number | null; active: number }

export function productsOf(sql: SqlStorage, companyId: number, productId?: number): Product[] {
  const rows = sql.exec<ProductRow>(`SELECT id, name, description, category_id, active FROM resto_products WHERE company_id = ?1 AND (?2 IS NULL OR id = ?2) ORDER BY name`, companyId, productId ?? null).toArray()
  const links = sql.exec<{ product_id: number; modifier_id: number; required: number; is_default: number }>(
    'SELECT product_id, modifier_id, required, is_default FROM resto_product_modifiers WHERE company_id = ? ORDER BY modifier_id', companyId).toArray()
  return rows.map(row => ({
    id: row.id, name: row.name, description: row.description, categoryId: row.category_id, active: row.active === 1,
    modifiers: links.filter(l => l.product_id === row.id).map((l): ProductModifier => ({ modifierId: l.modifier_id, required: l.required === 1, isDefault: l.is_default === 1 })),
  }))
}

/** Modifiers of a product as `productsOf` lists them, for reuse by the outlet menu. */
export const productModifiers = (sql: SqlStorage, companyId: number): Map<number, ProductModifier[]> =>
  new Map(productsOf(sql, companyId).map(p => [p.id, p.modifiers]))

const categoryExists = (sql: SqlStorage, companyId: number, id: number) => sql.exec('SELECT 1 FROM resto_categories WHERE id = ? AND company_id = ?', id, companyId).toArray().length > 0
const productNameTaken = (sql: SqlStorage, companyId: number, name: string, exceptId = 0) =>
  sql.exec('SELECT 1 FROM resto_products WHERE company_id = ? AND name = ? AND id <> ?', companyId, name, exceptId).toArray().length > 0

export function listProducts(sql: SqlStorage, userId: number, companyId: number): { products: Product[] } | RestoError {
  const scope = authorize(sql, userId, { companyId }, 'company_admin')
  if ('error' in scope) return scope
  return { products: productsOf(sql, companyId) }
}

export function createProduct(storage: Storage, userId: number, companyId: number, value: unknown): { product: Product } | RestoError {
  const input = parseNewProduct(value)
  if (!input) return { error: 'Nama produk wajib diisi (maksimal 100 karakter); deskripsi maksimal 300 karakter.', status: 400 }
  return storage.transactionSync(() => {
    const sql = storage.sql
    const scope = authorize(sql, userId, { companyId }, 'company_admin')
    if ('error' in scope) return scope
    return createProductInside(sql, companyId, userId, input)
  })
}

/** The creation itself, inside a caller's transaction after a company admin check. */
export function createProductInside(sql: SqlStorage, companyId: number, userId: number, input: ProductInput): { product: Product } | RestoError {
  if (input.categoryId !== null && !categoryExists(sql, companyId, input.categoryId)) return notFound
  if (productNameTaken(sql, companyId, input.name)) return conflict('Nama produk sudah dipakai di perusahaan ini.')
  const id = sql.exec<{ id: number }>('INSERT INTO resto_products (company_id, category_id, name, description) VALUES (?, ?, ?, ?) RETURNING id', companyId, input.categoryId, input.name, input.description).one().id
  writeAudit(sql, { companyId, actorUserId: userId, entity: 'product', entityId: String(id), action: 'product.create', detail: input.name })
  return { product: productsOf(sql, companyId, id)[0] }
}

export function updateProduct(storage: Storage, userId: number, companyId: number, productId: number, value: unknown): { product: Product } | RestoError {
  const input = parseProductEdit(value)
  if (!input) return { error: 'Perubahan produk tidak valid.', status: 400 }
  return storage.transactionSync(() => {
    const sql = storage.sql
    const scope = authorize(sql, userId, { companyId }, 'company_admin')
    if ('error' in scope) return scope
    return updateProductInside(sql, companyId, userId, productId, input)
  })
}

/** The edit itself, inside a caller's transaction after a company admin check. */
export function updateProductInside(sql: SqlStorage, companyId: number, userId: number, productId: number, input: Partial<ProductInput> & { active?: boolean }): { product: Product } | RestoError {
  const current = productsOf(sql, companyId, productId)[0]
  if (!current) return notFound
  if (input.categoryId != null && !categoryExists(sql, companyId, input.categoryId)) return notFound
  const name = input.name ?? current.name
  if (name.toLowerCase() !== current.name.toLowerCase() && productNameTaken(sql, companyId, name, productId)) return conflict('Nama produk sudah dipakai di perusahaan ini.')
  const next = {
    description: input.description ?? current.description,
    categoryId: input.categoryId === undefined ? current.categoryId : input.categoryId,
    active: input.active ?? current.active,
  }
  sql.exec('UPDATE resto_products SET name = ?, description = ?, category_id = ?, active = ? WHERE id = ?', name, next.description, next.categoryId, next.active ? 1 : 0, productId)
  const audit = (action: string, detail?: string) => writeAudit(sql, { companyId, actorUserId: userId, entity: 'product', entityId: String(productId), action, detail })
  if (name !== current.name) audit('product.update', `${current.name} → ${name}`)
  else if (next.description !== current.description || next.categoryId !== current.categoryId) audit('product.update', name)
  if (next.active !== current.active) audit(next.active ? 'product.restore' : 'product.archive', name)
  return { product: productsOf(sql, companyId, productId)[0] }
}

/** Replaces the modifiers a product offers with exactly the given set (each with its required and default flags). */
export function setProductModifiers(storage: Storage, userId: number, companyId: number, productId: number, value: unknown): { product: Product } | RestoError {
  const wanted = parseProductModifiers(value)
  if (!wanted) return { error: 'Daftar modifier tidak valid.', status: 400 }
  return storage.transactionSync(() => {
    const sql = storage.sql
    const scope = authorize(sql, userId, { companyId }, 'company_admin')
    if ('error' in scope) return scope
    return setModifiersInside(sql, companyId, userId, productId, wanted)
  })
}

/** Replaces the product's modifiers, inside a caller's transaction after a company admin check. */
export function setModifiersInside(sql: SqlStorage, companyId: number, userId: number, productId: number, wanted: ProductModifier[]): { product: Product } | RestoError {
  const current = productsOf(sql, companyId, productId)[0]
  if (!current) return notFound
  for (const { modifierId } of wanted) if (!sql.exec('SELECT 1 FROM resto_modifiers WHERE id = ? AND company_id = ?', modifierId, companyId).toArray().length) return notFound
  sql.exec('DELETE FROM resto_product_modifiers WHERE product_id = ?', productId)
  for (const m of wanted) sql.exec('INSERT INTO resto_product_modifiers (product_id, modifier_id, company_id, required, is_default) VALUES (?, ?, ?, ?, ?)', productId, m.modifierId, companyId, m.required ? 1 : 0, m.isDefault ? 1 : 0)
  const changed = JSON.stringify([...wanted].sort((a, b) => a.modifierId - b.modifierId)) !== JSON.stringify(current.modifiers)
  if (changed) writeAudit(sql, { companyId, actorUserId: userId, entity: 'product', entityId: String(productId), action: 'product.modifiers', detail: `${current.name}: ${wanted.length} modifier` })
  return { product: productsOf(sql, companyId, productId)[0] }
}
