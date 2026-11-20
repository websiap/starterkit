// Runs inside the Db Durable Object. The things the business sells and buys, with their categories and units.
import type { ListPage } from '@/features/list/contract'
import type { ImportIssue, Refusal } from '@/features/ledger/contract'
import { accountType } from '@/features/ledger/account-types'
import { parseNumber } from '@/ui/number'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { findItemKind, parseItem, type Category, type Item, type ItemHit, type ItemImportRecord, type ItemInput, type ItemSummary, type ItemUpdate, type TaxRate, type TaxRateInput, type Unit } from './contract'

const NOW = `strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`

// Entries, document lines, and stock movements that mention an item make it "used". Later plugins add their tables here.
const USED = `((SELECT count(*) FROM ledger_entries e WHERE e.item_id = i.id) + (SELECT count(*) FROM invoice_lines l WHERE l.item_id = i.id) + (SELECT count(*) FROM estimate_lines q WHERE q.item_id = i.id) + (SELECT count(*) FROM sales_receipt_lines k WHERE k.item_id = i.id) + (SELECT count(*) FROM credit_note_lines n WHERE n.item_id = i.id) + (SELECT count(*) FROM bill_lines bl WHERE bl.item_id = i.id) + (SELECT count(*) FROM vendor_credit_lines vl WHERE vl.item_id = i.id) + (SELECT count(*) FROM expense_lines xl WHERE xl.item_id = i.id) + (SELECT count(*) FROM stock_movements sm WHERE sm.item_id = i.id))`

// The balance of an inventory item is its last movement's (in the engine's order: date, inbound first, entry order).
const LAST_MOVE = `(SELECT %COLUMN% FROM stock_movements m WHERE m.item_id = i.id ORDER BY m.date DESC, m.direction DESC, m.seq DESC LIMIT 1)`
const ON_HAND = LAST_MOVE.replace('%COLUMN%', 'qty_after')
const STOCK_COLUMNS = `CASE WHEN i.kind = 'inventory' THEN coalesce(${ON_HAND}, 0) END AS on_hand,
    CASE WHEN i.kind = 'inventory' THEN coalesce(${LAST_MOVE.replace('%COLUMN%', 'value_after')}, 0) END AS stock_value,
    i.reorder_point,
    CASE WHEN i.kind = 'inventory' AND i.reorder_point > 0 AND coalesce(${ON_HAND}, 0) <= i.reorder_point THEN 1 ELSE 0 END AS low_stock`
const SUMMARY = `SELECT i.id, i.kind, i.code, i.name, c.name AS category_name, u.name AS unit_name, i.sellable, i.purchasable, i.sell_price, i.cost_price, i.active,
    ${STOCK_COLUMNS}
  FROM items i LEFT JOIN item_categories c ON c.id = i.category_id LEFT JOIN units u ON u.id = i.unit_id`
const FULL = `SELECT i.id, i.kind, i.code, i.name, c.name AS category_name, u.name AS unit_name, i.sellable, i.purchasable, i.sell_price, i.cost_price, i.active,
    ${STOCK_COLUMNS},
    i.category_id, i.unit_id, i.sell_account_id, sa.code || ' ' || sa.name AS sell_account_name, i.sell_tax_id, st.name AS sell_tax_name, i.sell_description,
    i.cost_account_id, ca.code || ' ' || ca.name AS cost_account_name, i.purchase_tax_id, pt.name AS purchase_tax_name, i.purchase_description,
    i.inventory_account_id, ia.code || ' ' || ia.name AS inventory_account_name, i.cogs_account_id, ga.code || ' ' || ga.name AS cogs_account_name,
    EXISTS (SELECT 1 FROM stock_movements sm WHERE sm.item_id = i.id) AS has_movements,
    ${USED} AS used, i.version, i.created_at, i.updated_at
  FROM items i LEFT JOIN item_categories c ON c.id = i.category_id LEFT JOIN units u ON u.id = i.unit_id
    LEFT JOIN accounts sa ON sa.id = i.sell_account_id LEFT JOIN accounts ca ON ca.id = i.cost_account_id
    LEFT JOIN accounts ia ON ia.id = i.inventory_account_id LEFT JOIN accounts ga ON ga.id = i.cogs_account_id
    LEFT JOIN tax_rates st ON st.id = i.sell_tax_id LEFT JOIN tax_rates pt ON pt.id = i.purchase_tax_id`

type Flags = 'sellable' | 'purchasable' | 'active'
type SummaryRow = Omit<ItemSummary, Flags | 'low_stock'> & Record<Flags | 'low_stock', number>
type ItemRow = Omit<Item, Flags | 'has_movements' | 'low_stock'> & Record<Flags | 'has_movements' | 'low_stock', number>

const missing: Refusal = { error: 'Barang tidak ditemukan.', status: 404 }

const ITEM_LIST: ListSpec = {
  search: "name || ' ' || coalesce(code, '') || ' ' || coalesce(category_name, '')",
  sort: { name: 'name COLLATE NOCASE', code: "coalesce(code, '') COLLATE NOCASE", sell_price: 'sell_price', cost_price: 'cost_price', on_hand: 'coalesce(on_hand, -1)', stock_value: 'coalesce(stock_value, -1)' },
  defaultSort: 'name',
  facets: {
    kind: { column: 'kind', values: { service: 'service', non_inventory: 'non_inventory', inventory: 'inventory' } },
    status: { column: 'active', values: { active: 1, inactive: 0 } },
    stock: { column: 'low_stock', values: { low: 1 } },
  },
}

/** Items, one page: `?q=&kind=&status=&sort=&page=&size=`. */
export function listItems(sql: SqlStorage, search: string): ListPage<ItemSummary> {
  const page = listPage<SummaryRow>(sql, `(${SUMMARY})`, '*', ITEM_LIST, parseListQuery(new URLSearchParams(search), ITEM_LIST))
  return { total: page.total, items: page.items.map((row) => ({ ...row, sellable: row.sellable === 1, purchasable: row.purchasable === 1, active: row.active === 1, low_stock: row.low_stock === 1 })) }
}

export function getItem(sql: SqlStorage, id: number): Item | null {
  const row = sql.exec<ItemRow>(`${FULL} WHERE i.id = ?`, id).toArray()[0]
  return row ? ({ ...row, sellable: row.sellable === 1, purchasable: row.purchasable === 1, active: row.active === 1, has_movements: row.has_movements === 1, low_stock: row.low_stock === 1 }) : null
}

// ---- Rules ----

type AccountRow = { type: string; active: number; children: number }

/** Refuses an account that is unknown, inactive (unless `keep`), a header, or not of the types the field takes. */
function checkAccount(sql: SqlStorage, id: number | null, field: string, roots: readonly string[], what: string, keep: number | null): Refusal | null {
  if (id === null) return { error: `Pilih akun ${what}.`, field, status: 400 }
  const account = sql.exec<AccountRow>('SELECT a.type, a.active, (SELECT count(*) FROM accounts c WHERE c.parent_id = a.id) AS children FROM accounts a WHERE a.id = ?', id).toArray()[0]
  if (!account) return { error: 'Akun tidak ditemukan.', field, status: 400 }
  if (!account.active && id !== keep) return { error: 'Akun itu nonaktif.', field, status: 400 }
  if (account.children > 0) return { error: 'Akun induk tidak bisa dipakai. Pilih sub-akunnya.', field, status: 400 }
  const type = accountType(account.type)
  if (!type || !roots.includes(type.root) || account.type === 'accounts-receivable' || account.type === 'accounts-payable') return { error: `Akun ${what} harus bertipe ${roots.includes('income') ? 'pendapatan' : 'beban atau aset'}.`, field, status: 400 }
  return null
}

function checkTax(sql: SqlStorage, id: number | null, field: string, side: 'output' | 'input', keep: number | null): Refusal | null {
  if (id === null) return null
  const tax = sql.exec<{ kind: string; active: number }>('SELECT kind, active FROM tax_rates WHERE id = ?', id).toArray()[0]
  if (!tax) return { error: 'Tarif pajak tidak ditemukan.', field, status: 400 }
  if (!tax.active && id !== keep) return { error: 'Tarif pajak itu nonaktif.', field, status: 400 }
  if (tax.kind !== 'both' && tax.kind !== side) return { error: `Tarif pajak itu bukan untuk ${side === 'output' ? 'penjualan' : 'pembelian'}.`, field, status: 400 }
  return null
}

/** What the form does not use is cleared: an item that is not sold keeps no sales price, account, or tax. */
function normalized(input: ItemInput): ItemInput {
  return {
    ...input, code: input.code,
    ...(input.sellable ? {} : { sellPrice: 0, sellAccountId: null, sellTaxId: null, sellDescription: '' }),
    ...(input.purchasable ? {} : { costPrice: 0, costAccountId: null, purchaseTaxId: null, purchaseDescription: '' }),
  }
}

/** The system accounts an inventory item takes when the form names none. */
const systemAccount = (sql: SqlStorage, key: 'inventory' | 'cogs') => sql.exec<{ id: number }>('SELECT id FROM accounts WHERE system_key = ?', key).toArray()[0]?.id ?? null

/**
 * An inventory item has an inventory account and a cost-of-goods-sold account (the system ones when none is named); a
 * bill buys it into the inventory account, so its cost account is that one. Other kinds keep none of the three.
 */
function withInventoryDefaults(sql: SqlStorage, input: ItemInput): ItemInput {
  if (input.kind !== 'inventory') return { ...input, inventoryAccountId: null, cogsAccountId: null, reorderPoint: 0 }
  const inventoryAccountId = input.inventoryAccountId ?? systemAccount(sql, 'inventory')
  return { ...input, inventoryAccountId, cogsAccountId: input.cogsAccountId ?? systemAccount(sql, 'cogs'), costAccountId: input.purchasable ? inventoryAccountId : null }
}

const SERVICE_OR_PLAIN = new Set(['service', 'non_inventory'])

/** An inventory item's accounts: the inventory account of type Persediaan, the cost account of type Harga Pokok Penjualan. */
function inventoryAccountRefusal(sql: SqlStorage, input: ItemInput, existing: Item | null): Refusal | null {
  const check = (id: number | null, field: string, type: string, what: string, keep: number | null): Refusal | null => {
    if (id === null) return { error: `Pilih akun ${what}.`, field, status: 400 }
    const account = sql.exec<AccountRow>('SELECT a.type, a.active, (SELECT count(*) FROM accounts c WHERE c.parent_id = a.id) AS children FROM accounts a WHERE a.id = ?', id).toArray()[0]
    if (!account) return { error: 'Akun tidak ditemukan.', field, status: 400 }
    if (!account.active && id !== keep) return { error: 'Akun itu nonaktif.', field, status: 400 }
    if (account.children > 0) return { error: 'Akun induk tidak bisa dipakai. Pilih sub-akunnya.', field, status: 400 }
    if (account.type !== type) return { error: `Akun ${what} harus bertipe ${accountType(type)!.label}.`, field, status: 400 }
    return null
  }
  if (existing?.has_movements && input.inventoryAccountId !== existing.inventory_account_id) {
    return { error: 'Akun persediaan barang yang sudah punya stok tidak bisa diubah. Catatan stoknya sudah tercatat di akun itu.', field: 'inventoryAccountId', status: 400 }
  }
  return check(input.inventoryAccountId, 'inventoryAccountId', 'inventory', 'persediaan', existing?.inventory_account_id ?? null)
    ?? check(input.cogsAccountId, 'cogsAccountId', 'cost-of-goods-sold', 'harga pokok', existing?.cogs_account_id ?? null)
}

function itemRefusal(sql: SqlStorage, input: ItemInput, existing: Item | null): Refusal | null {
  if (existing && existing.kind !== input.kind && existing.used > 0) {
    // A used item's old documents have no stock movements, so stock could go negative on their dates: it cannot become an inventory item.
    if (input.kind === 'inventory') return { error: 'Barang yang sudah dipakai transaksi tidak bisa dijadikan barang persediaan. Buat barang baru untuk stok.', field: 'kind', status: 400 }
    if (!(SERVICE_OR_PLAIN.has(existing.kind) && SERVICE_OR_PLAIN.has(input.kind))) return { error: 'Jenis barang yang sudah dipakai transaksi tidak bisa diubah.', field: 'kind', status: 400 }
  }
  if (!input.sellable && !input.purchasable) return { error: 'Pilih dijual, dibeli, atau keduanya.', field: 'sellable', status: 400 }
  if (input.kind === 'inventory') {
    const refusal = inventoryAccountRefusal(sql, input, existing)
    if (refusal) return refusal
  }
  const self = existing?.id ?? null
  if (sql.exec('SELECT 1 FROM items WHERE name = ? COLLATE NOCASE AND id IS NOT ?', input.name, self).toArray().length) return { error: 'Nama sudah dipakai barang lain.', field: 'name', status: 409 }
  if (input.code && sql.exec('SELECT 1 FROM items WHERE code = ? COLLATE NOCASE AND id IS NOT ?', input.code, self).toArray().length) return { error: 'Kode sudah dipakai barang lain.', field: 'code', status: 409 }
  if (input.categoryId !== null && !sql.exec('SELECT 1 FROM item_categories WHERE id = ?', input.categoryId).toArray().length) return { error: 'Kategori tidak ditemukan.', field: 'categoryId', status: 400 }
  if (input.unitId !== null && !sql.exec('SELECT 1 FROM units WHERE id = ?', input.unitId).toArray().length) return { error: 'Satuan tidak ditemukan.', field: 'unitId', status: 400 }
  if (input.sellable) {
    const refusal = checkAccount(sql, input.sellAccountId, 'sellAccountId', ['income'], 'penjualan', existing?.sell_account_id ?? null) ?? checkTax(sql, input.sellTaxId, 'sellTaxId', 'output', existing?.sell_tax_id ?? null)
    if (refusal) return refusal
  }
  if (input.purchasable) {
    const refusal = checkAccount(sql, input.costAccountId, 'costAccountId', ['expense', 'asset'], 'pembelian', existing?.cost_account_id ?? null) ?? checkTax(sql, input.purchaseTaxId, 'purchaseTaxId', 'input', existing?.purchase_tax_id ?? null)
    if (refusal) return refusal
  }
  return null
}

const COLUMNS = ['kind', 'code', 'name', 'category_id', 'unit_id', 'sellable', 'purchasable', 'sell_price', 'sell_account_id', 'sell_tax_id', 'sell_description',
  'cost_price', 'cost_account_id', 'purchase_tax_id', 'purchase_description', 'inventory_account_id', 'cogs_account_id', 'reorder_point']
const values = (i: ItemInput) => [i.kind, i.code || null, i.name, i.categoryId, i.unitId, i.sellable ? 1 : 0, i.purchasable ? 1 : 0, i.sellPrice, i.sellAccountId, i.sellTaxId, i.sellDescription,
  i.costPrice, i.costAccountId, i.purchaseTaxId, i.purchaseDescription, i.inventoryAccountId, i.cogsAccountId, i.reorderPoint]

function insertItem(sql: SqlStorage, input: ItemInput): number {
  return sql.exec<{ id: number }>(`INSERT INTO items (${COLUMNS.join(', ')}) VALUES (${COLUMNS.map(() => '?').join(', ')}) RETURNING id`, ...values(input)).one().id
}

export function createItem(sql: SqlStorage, raw: ItemInput): { item: Item } | Refusal {
  const input = withInventoryDefaults(sql, normalized(raw))
  const refusal = itemRefusal(sql, input, null)
  if (refusal) return refusal
  return { item: getItem(sql, insertItem(sql, input))! }
}

/** Saves an item form. A stale `version` answers 409. A used item may switch only between service and non-inventory. */
export function updateItem(sql: SqlStorage, id: number, raw: ItemUpdate): { item: Item } | Refusal {
  const existing = getItem(sql, id)
  if (!existing) return missing
  if (existing.version !== raw.version) return { error: 'Barang ini baru saja diubah orang lain. Muat ulang lalu coba lagi.', status: 409 }
  const input = withInventoryDefaults(sql, normalized(raw))
  const refusal = itemRefusal(sql, input, existing)
  if (refusal) return refusal
  sql.exec(`UPDATE items SET ${COLUMNS.map((column) => `${column} = ?`).join(', ')}, version = version + 1, updated_at = ${NOW} WHERE id = ?`, ...values(input), id)
  return { item: getItem(sql, id)! }
}

export function setItemActive(sql: SqlStorage, id: number, active: boolean): { item: Item } | Refusal {
  if (!getItem(sql, id)) return missing
  sql.exec(`UPDATE items SET active = ?, version = version + 1, updated_at = ${NOW} WHERE id = ?`, active ? 1 : 0, id)
  return { item: getItem(sql, id)! }
}

/** Deletes an item no entry or document mentions; a used one can only be deactivated. */
export function deleteItem(sql: SqlStorage, id: number): { deleted: true } | Refusal {
  const item = getItem(sql, id)
  if (!item) return missing
  if (item.used > 0) return { error: 'Barang yang sudah dipakai transaksi tidak bisa dihapus. Nonaktifkan saja.', status: 400 }
  sql.exec('DELETE FROM items WHERE id = ?', id)
  return { deleted: true }
}

/** Items for pickers and the command palette. `purpose` 'sell' or 'buy' offers only active items sold or bought. */
export function searchItems(sql: SqlStorage, query: string, purpose: string | null = null): ItemHit[] {
  const like = `%${query.replace(/[\\%_]/g, '\\$&')}%`
  const filter = purpose === 'sell' ? 'AND i.active = 1 AND i.sellable = 1' : purpose === 'buy' ? 'AND i.active = 1 AND i.purchasable = 1' : ''
  return sql.exec<Omit<ItemHit, 'sellable' | 'purchasable' | 'label' | 'description'> & { name: string; code: string | null; unit: string | null; sellable: number; purchasable: number; active: number }>(
    `SELECT i.id, i.kind, i.name, i.code, u.name AS unit, i.sellable, i.purchasable, i.sell_price, i.cost_price, i.active
     FROM items i LEFT JOIN units u ON u.id = i.unit_id
     WHERE (i.name LIKE ?1 ESCAPE '\\' OR i.code LIKE ?1 ESCAPE '\\') ${filter} ORDER BY i.active DESC, i.name COLLATE NOCASE LIMIT 8`, like).toArray()
    .map((row) => ({
      id: row.id, kind: row.kind, label: row.name, sellable: row.sellable === 1, purchasable: row.purchasable === 1, sell_price: row.sell_price, cost_price: row.cost_price,
      description: [row.code, row.unit, row.active ? '' : 'nonaktif'].filter(Boolean).join(' · '),
    }))
}

// ---- Categories and units ----

type CategoryRow = Omit<Category, 'active'> & { active: number }
const CATEGORY = 'SELECT c.id, c.name, c.active, (SELECT count(*) FROM items i WHERE i.category_id = c.id) AS items FROM item_categories c'
const toCategory = (row: CategoryRow): Category => ({ ...row, active: row.active === 1 })
const UNIT = 'SELECT u.id, u.name, (SELECT count(*) FROM items i WHERE i.unit_id = u.id) AS items FROM units u'

export const listCategories = (sql: SqlStorage): Category[] => sql.exec<CategoryRow>(`${CATEGORY} ORDER BY c.name COLLATE NOCASE`).toArray().map(toCategory)
export const listUnits = (sql: SqlStorage): Unit[] => sql.exec<Unit>(`${UNIT} ORDER BY u.name COLLATE NOCASE`).toArray()

const taken = (noun: string): Refusal => ({ error: `Nama ${noun} sudah ada.`, field: 'name', status: 409 })

export function createCategory(sql: SqlStorage, name: string): { category: Category } | Refusal {
  if (sql.exec('SELECT 1 FROM item_categories WHERE name = ? COLLATE NOCASE', name).toArray().length) return taken('kategori')
  const { id } = sql.exec<{ id: number }>('INSERT INTO item_categories (name) VALUES (?) RETURNING id', name).one()
  return { category: toCategory(sql.exec<CategoryRow>(`${CATEGORY} WHERE c.id = ?`, id).one()) }
}

export function updateCategory(sql: SqlStorage, id: number, name: string, active: boolean): { category: Category } | Refusal {
  if (!sql.exec('SELECT 1 FROM item_categories WHERE id = ?', id).toArray().length) return { error: 'Kategori tidak ditemukan.', status: 404 }
  if (sql.exec('SELECT 1 FROM item_categories WHERE name = ? COLLATE NOCASE AND id <> ?', name, id).toArray().length) return taken('kategori')
  sql.exec('UPDATE item_categories SET name = ?, active = ? WHERE id = ?', name, active ? 1 : 0, id)
  return { category: toCategory(sql.exec<CategoryRow>(`${CATEGORY} WHERE c.id = ?`, id).one()) }
}

export function deleteCategory(sql: SqlStorage, id: number): { deleted: true } | Refusal {
  const category = sql.exec<CategoryRow>(`${CATEGORY} WHERE c.id = ?`, id).toArray()[0]
  if (!category) return { error: 'Kategori tidak ditemukan.', status: 404 }
  if (category.items > 0) return { error: 'Kategori yang masih dipakai barang tidak bisa dihapus. Pindahkan barangnya atau nonaktifkan kategori.', status: 400 }
  sql.exec('DELETE FROM item_categories WHERE id = ?', id)
  return { deleted: true }
}

export function createUnit(sql: SqlStorage, name: string): { unit: Unit } | Refusal {
  if (sql.exec('SELECT 1 FROM units WHERE name = ? COLLATE NOCASE', name).toArray().length) return taken('satuan')
  const { id } = sql.exec<{ id: number }>('INSERT INTO units (name) VALUES (?) RETURNING id', name).one()
  return { unit: sql.exec<Unit>(`${UNIT} WHERE u.id = ?`, id).one() }
}

export function updateUnit(sql: SqlStorage, id: number, name: string): { unit: Unit } | Refusal {
  if (!sql.exec('SELECT 1 FROM units WHERE id = ?', id).toArray().length) return { error: 'Satuan tidak ditemukan.', status: 404 }
  if (sql.exec('SELECT 1 FROM units WHERE name = ? COLLATE NOCASE AND id <> ?', name, id).toArray().length) return taken('satuan')
  sql.exec('UPDATE units SET name = ? WHERE id = ?', name, id)
  return { unit: sql.exec<Unit>(`${UNIT} WHERE u.id = ?`, id).one() }
}

export function deleteUnit(sql: SqlStorage, id: number): { deleted: true } | Refusal {
  const unit = sql.exec<Unit>(`${UNIT} WHERE u.id = ?`, id).toArray()[0]
  if (!unit) return { error: 'Satuan tidak ditemukan.', status: 404 }
  if (unit.items > 0) return { error: 'Satuan yang masih dipakai barang tidak bisa dihapus.', status: 400 }
  sql.exec('DELETE FROM units WHERE id = ?', id)
  return { deleted: true }
}

// ---- Tax rates ----

type TaxRow = Omit<TaxRate, 'active' | 'is_default'> & { active: number; is_default: number }
const TAX = `SELECT t.id, t.name, t.code, t.rate, t.kind, t.output_account_id, t.input_account_id, t.active, t.is_default,
    (SELECT count(*) FROM items i WHERE i.sell_tax_id = t.id OR i.purchase_tax_id = t.id)
      + (SELECT count(*) FROM invoice_lines l WHERE l.tax_rate_id = t.id) + (SELECT count(*) FROM estimate_lines l WHERE l.tax_rate_id = t.id) + (SELECT count(*) FROM sales_receipt_lines l WHERE l.tax_rate_id = t.id) + (SELECT count(*) FROM credit_note_lines l WHERE l.tax_rate_id = t.id) + (SELECT count(*) FROM bill_lines l WHERE l.tax_rate_id = t.id) + (SELECT count(*) FROM vendor_credit_lines l WHERE l.tax_rate_id = t.id) + (SELECT count(*) FROM expense_lines l WHERE l.tax_rate_id = t.id) AS used,
    oa.code || ' ' || oa.name AS output_account_name, ia.code || ' ' || ia.name AS input_account_name
  FROM tax_rates t LEFT JOIN accounts oa ON oa.id = t.output_account_id LEFT JOIN accounts ia ON ia.id = t.input_account_id`
const toTax = (row: TaxRow): TaxRate => ({ ...row, active: row.active === 1, is_default: row.is_default === 1 })
const missingTax: Refusal = { error: 'Tarif pajak tidak ditemukan.', status: 404 }

export const listTaxRates = (sql: SqlStorage): TaxRate[] => sql.exec<TaxRow>(`${TAX} ORDER BY t.rate DESC, t.name COLLATE NOCASE`).toArray().map(toTax)
const getTaxRate = (sql: SqlStorage, id: number): TaxRate | null => { const row = sql.exec<TaxRow>(`${TAX} WHERE t.id = ?`, id).toArray()[0]; return row ? toTax(row) : null }

/** Output tax (collected) goes to a liability account, input tax (paid) to an asset account; null is the system account. */
function taxAccountRefusal(sql: SqlStorage, id: number | null, field: string, root: 'liability' | 'asset', keep: number | null): Refusal | null {
  if (id === null) return null
  const account = sql.exec<AccountRow>('SELECT a.type, a.active, (SELECT count(*) FROM accounts c WHERE c.parent_id = a.id) AS children FROM accounts a WHERE a.id = ?', id).toArray()[0]
  if (!account) return { error: 'Akun tidak ditemukan.', field, status: 400 }
  if (!account.active && id !== keep) return { error: 'Akun itu nonaktif.', field, status: 400 }
  if (account.children > 0) return { error: 'Akun induk tidak bisa dipakai. Pilih sub-akunnya.', field, status: 400 }
  if (accountType(account.type)?.root !== root) return { error: `Akun ${root === 'liability' ? 'pajak keluaran' : 'pajak masukan'} harus bertipe ${root === 'liability' ? 'liabilitas' : 'aset'}.`, field, status: 400 }
  return null
}

/** The account of the side a rate does not serve is dropped. */
const normalizedTax = (input: TaxRateInput): TaxRateInput => ({
  ...input, outputAccountId: input.kind === 'input' ? null : input.outputAccountId, inputAccountId: input.kind === 'output' ? null : input.inputAccountId,
})

function taxRefusal(sql: SqlStorage, input: TaxRateInput, existing: TaxRate | null): Refusal | null {
  const self = existing?.id ?? null
  if (sql.exec('SELECT 1 FROM tax_rates WHERE name = ? COLLATE NOCASE AND id IS NOT ?', input.name, self).toArray().length) return { error: 'Nama sudah dipakai tarif lain.', field: 'name', status: 409 }
  if (sql.exec('SELECT 1 FROM tax_rates WHERE code = ? COLLATE NOCASE AND id IS NOT ?', input.code, self).toArray().length) return { error: 'Kode sudah dipakai tarif lain.', field: 'code', status: 409 }
  const refusal = taxAccountRefusal(sql, input.outputAccountId, 'outputAccountId', 'liability', existing?.output_account_id ?? null)
    ?? taxAccountRefusal(sql, input.inputAccountId, 'inputAccountId', 'asset', existing?.input_account_id ?? null)
  if (refusal) return refusal
  if (existing && input.kind !== 'both') {
    const side = input.kind === 'output' ? 'purchase_tax_id' : 'sell_tax_id'
    if (sql.exec(`SELECT 1 FROM items WHERE ${side} = ?`, existing.id).toArray().length) return { error: `Tarif ini dipakai barang untuk ${input.kind === 'output' ? 'pembelian' : 'penjualan'}, jadi jenisnya tidak bisa dipersempit.`, field: 'kind', status: 400 }
  }
  if (input.isDefault && existing && !existing.active) return { error: 'Tarif nonaktif tidak bisa dijadikan bawaan.', field: 'isDefault', status: 400 }
  return null
}

export function createTaxRate(sql: SqlStorage, raw: TaxRateInput): { taxRate: TaxRate } | Refusal {
  const input = normalizedTax(raw)
  const refusal = taxRefusal(sql, input, null)
  if (refusal) return refusal
  if (input.isDefault) sql.exec('UPDATE tax_rates SET is_default = 0')
  const { id } = sql.exec<{ id: number }>('INSERT INTO tax_rates (name, code, rate, kind, output_account_id, input_account_id, is_default) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id',
    input.name, input.code, input.rate, input.kind, input.outputAccountId, input.inputAccountId, input.isDefault ? 1 : 0).one()
  return { taxRate: getTaxRate(sql, id)! }
}

/** Saves a tax rate form. Setting the default clears it on the others. A rate already used keeps working: documents keep the rate they were made with. */
export function updateTaxRate(sql: SqlStorage, id: number, raw: TaxRateInput): { taxRate: TaxRate } | Refusal {
  const existing = getTaxRate(sql, id)
  if (!existing) return missingTax
  const input = normalizedTax(raw)
  const refusal = taxRefusal(sql, input, existing)
  if (refusal) return refusal
  if (input.isDefault) sql.exec('UPDATE tax_rates SET is_default = 0')
  sql.exec('UPDATE tax_rates SET name = ?, code = ?, rate = ?, kind = ?, output_account_id = ?, input_account_id = ?, is_default = ? WHERE id = ?',
    input.name, input.code, input.rate, input.kind, input.outputAccountId, input.inputAccountId, input.isDefault ? 1 : 0, id)
  return { taxRate: getTaxRate(sql, id)! }
}

/** Deactivating a rate also takes away its default mark. */
export function setTaxRateActive(sql: SqlStorage, id: number, active: boolean): { taxRate: TaxRate } | Refusal {
  if (!getTaxRate(sql, id)) return missingTax
  sql.exec('UPDATE tax_rates SET active = ?, is_default = CASE WHEN ? = 0 THEN 0 ELSE is_default END WHERE id = ?', active ? 1 : 0, active ? 1 : 0, id)
  return { taxRate: getTaxRate(sql, id)! }
}

/** Deletes a rate no item uses; a used one can only be deactivated. */
export function deleteTaxRate(sql: SqlStorage, id: number): { deleted: true } | Refusal {
  const rate = getTaxRate(sql, id)
  if (!rate) return missingTax
  if (rate.used > 0) return { error: 'Tarif yang sudah dipakai tidak bisa dihapus. Nonaktifkan saja.', status: 400 }
  sql.exec('DELETE FROM tax_rates WHERE id = ?', id)
  return { deleted: true }
}

// ---- Paste import ----

const IMPORT_FIELD: Record<string, string> = {
  code: 'code', name: 'name', kind: 'kind', sellable: 'kind', categoryId: 'category', unitId: 'unit', sellPrice: 'sellPrice', sellAccountId: 'sellAccount',
  sellTaxId: 'tax', costPrice: 'costPrice', costAccountId: 'costAccount', purchaseTaxId: 'tax',
}

type PlannedItem = { row: number; input: ItemInput; category: string | null }

/**
 * Checks pasted items with the form's own rules, against the chart, the tax rates, the units, and each other (names
 * and codes compare ignoring case). Only new items. A category that does not exist yet is created by the commit; a
 * unit must exist. An item with a sales price or account is sold, one with a cost price or account is bought (with
 * neither, it is sold). Missing accounts take the first postable income account (sales) or the cost of goods sold
 * account (purchases). The one tax column applies to the sale and the purchase, where its kind allows.
 */
function planItemsImport(sql: SqlStorage, records: readonly ItemImportRecord[]): { issues: ImportIssue[]; plan: PlannedItem[] } {
  const issues: ImportIssue[] = []
  const flag = (row: number, field: string | undefined, message: string) => { if (!issues.some((issue) => issue.row === row && issue.field === field)) issues.push({ row, field, message }) }
  const decimals = sql.exec<{ precision: number }>('SELECT c.precision FROM ledger_books b JOIN currencies c ON c.code = b.base_currency WHERE b.id = 1').toArray()[0]?.precision ?? 0

  const accounts = sql.exec<{ id: number; code: string; name: string; type: string }>(
    'SELECT a.id, a.code, a.name, a.type FROM accounts a WHERE a.active = 1 AND NOT EXISTS (SELECT 1 FROM accounts c WHERE c.parent_id = a.id) ORDER BY a.code COLLATE NOCASE').toArray()
  const account = (text: string) => accounts.find((a) => a.code.toLowerCase() === text.toLowerCase()) ?? accounts.find((a) => a.name.toLowerCase() === text.toLowerCase())
  const defaultSell = accounts.find((a) => a.type === 'income')
  const defaultCost = accounts.find((a) => a.type === 'cost-of-goods-sold') ?? accounts.find((a) => a.type === 'expense')
  const units = new Map(sql.exec<{ id: number; name: string }>('SELECT id, name FROM units').toArray().map((u) => [u.name.toLowerCase(), u.id]))
  const taxes = listTaxRates(sql).filter((t) => t.active)
  const names = new Map(sql.exec<{ name: string }>('SELECT name FROM items').toArray().map((i) => [i.name.toLowerCase(), 0]))
  const codes = new Map(sql.exec<{ code: string }>('SELECT code FROM items WHERE code IS NOT NULL').toArray().map((i) => [i.code.toLowerCase(), 0]))
  const price = (row: number, field: string, text: string) => {
    const result = parseNumber(text.trim(), { decimals })
    if (!result.ok) { flag(row, field, result.error); return 0 }
    if (result.value !== null && result.value < 0) { flag(row, field, 'Harga tidak boleh negatif.'); return 0 }
    return result.value ?? 0
  }

  const plan: PlannedItem[] = []
  records.forEach((record, row) => {
    const text = (value: string) => value.trim()
    const kind = findItemKind(text(record.kind))
    if (!kind) flag(row, 'kind', text(record.kind) ? `Jenis "${text(record.kind)}" tidak dikenal. Pakai Jasa, Non-persediaan, atau Persediaan.` : 'Jenis wajib: Jasa, Non-persediaan, atau Persediaan.')
    const sellText = text(record.sellAccount)
    const costText = text(record.costAccount)
    const buying = text(record.costPrice) !== '' || costText !== ''
    const selling = text(record.sellPrice) !== '' || sellText !== '' || !buying

    const sellAccount = sellText ? account(sellText) : defaultSell
    if (selling && !sellAccount) flag(row, 'sellAccount', sellText ? `Akun ${sellText} tidak ditemukan.` : 'Tidak ada akun pendapatan untuk dipakai.')
    const costAccount = costText ? account(costText) : defaultCost
    if (buying && !costAccount) flag(row, 'costAccount', costText ? `Akun ${costText} tidak ditemukan.` : 'Tidak ada akun beban untuk dipakai.')

    const unitText = text(record.unit)
    const unitId = unitText ? units.get(unitText.toLowerCase()) ?? null : null
    if (unitText && unitId === null) flag(row, 'unit', `Satuan ${unitText} tidak ada. Tambahkan dulu di halaman Satuan.`)
    const categoryText = text(record.category)
    if (categoryText.length > 60) flag(row, 'category', 'Nama kategori maks. 60 karakter.')

    const taxText = text(record.tax)
    const tax = taxText ? taxes.find((t) => t.name.toLowerCase() === taxText.toLowerCase() || t.code.toLowerCase() === taxText.toLowerCase()) : undefined
    if (taxText && !tax) flag(row, 'tax', `Tarif pajak ${taxText} tidak ditemukan atau nonaktif.`)
    const sellTax = tax && selling && tax.kind !== 'input' ? tax.id : null
    const purchaseTax = tax && buying && tax.kind !== 'output' ? tax.id : null
    if (tax && !sellTax && !purchaseTax) flag(row, 'tax', `Tarif pajak ${tax.name} tidak cocok untuk barang ini.`)

    const input: ItemInput = {
      kind: kind ?? 'non_inventory', code: text(record.code), name: text(record.name), categoryId: null, unitId,
      sellable: selling, purchasable: buying,
      sellPrice: selling ? price(row, 'sellPrice', record.sellPrice) : 0, sellAccountId: selling ? sellAccount?.id ?? null : null, sellTaxId: sellTax, sellDescription: '',
      costPrice: buying ? price(row, 'costPrice', record.costPrice) : 0, costAccountId: buying ? costAccount?.id ?? null : null, purchaseTaxId: purchaseTax, purchaseDescription: '',
      inventoryAccountId: null, cogsAccountId: null, reorderPoint: 0,
    }
    // The form's own field checks (lengths, code format), then its rules against the chart; names and codes against the paste.
    const parsed = parseItem(input)
    if ('error' in parsed) return void flag(row, parsed.field && IMPORT_FIELD[parsed.field], parsed.error)
    if (issues.some((issue) => issue.row === row)) return
    const refusal = itemRefusal(sql, withInventoryDefaults(sql, { ...parsed, sellAccountId: input.sellAccountId, purchaseTaxId: input.purchaseTaxId }), null)
    if (refusal) {
      const message = refusal.field === 'name' ? `${input.name} sudah ada di daftar.` : refusal.field === 'code' ? `Kode ${input.code} sudah dipakai.` : refusal.error
      return void flag(row, refusal.field && IMPORT_FIELD[refusal.field], message)
    }
    const nameKey = input.name.toLowerCase()
    if (names.has(nameKey)) return void flag(row, 'name', `${input.name} dobel dengan baris ${names.get(nameKey)} tempelan.`)
    names.set(nameKey, row + 1)
    if (input.code) {
      const codeKey = input.code.toLowerCase()
      if (codes.has(codeKey)) return void flag(row, 'code', `Kode ${input.code} dobel dengan baris ${codes.get(codeKey)} tempelan.`)
      codes.set(codeKey, row + 1)
    }
    plan.push({ row, input, category: categoryText || null })
  })
  return { issues: issues.sort((a, b) => a.row - b.row), plan }
}

export function previewItemsImport(sql: SqlStorage, records: readonly ItemImportRecord[]): { issues: ImportIssue[] } {
  return { issues: planItemsImport(sql, records).issues }
}

/** Adds every pasted item (and the categories they name that do not exist yet), or none when any row has an issue (400 with the issues). */
export function commitItemsImport(storage: DurableObjectStorage, records: readonly ItemImportRecord[]): { created: number } | Refusal & { issues: ImportIssue[] } {
  const sql = storage.sql
  const { issues, plan } = planItemsImport(sql, records)
  if (issues.length) return { error: 'Perbaiki baris yang ditandai, lalu impor lagi.', status: 400, issues }
  storage.transactionSync(() => {
    const ids = new Map(sql.exec<{ id: number; name: string }>('SELECT id, name FROM item_categories').toArray().map((c) => [c.name.toLowerCase(), c.id]))
    for (const item of plan) {
      let categoryId: number | null = null
      if (item.category) {
        categoryId = ids.get(item.category.toLowerCase()) ?? sql.exec<{ id: number }>('INSERT INTO item_categories (name) VALUES (?) RETURNING id', item.category).one().id
        ids.set(item.category.toLowerCase(), categoryId)
      }
      insertItem(sql, withInventoryDefaults(sql, { ...item.input, categoryId }))
    }
  })
  return { created: plan.length }
}
