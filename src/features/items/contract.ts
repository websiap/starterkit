// Shared by client and server: no React, Hono, or database imports.
import { IMPORT_MAX_ROWS, type FieldError } from '@/features/ledger/contract'

export type ItemKind = 'service' | 'non_inventory' | 'inventory'
export const ITEM_KINDS: Record<ItemKind, { label: string; hint: string }> = {
  service: { label: 'Jasa', hint: 'Tidak berwujud, tanpa stok.' },
  non_inventory: { label: 'Non-persediaan', hint: 'Barang yang tidak dihitung stoknya.' },
  inventory: { label: 'Persediaan', hint: 'Barang dengan stok dan harga pokok rata-rata.' },
}
export const SELECTABLE_KINDS: ItemKind[] = ['service', 'non_inventory', 'inventory']

export type ItemSummary = {
  id: number
  kind: ItemKind
  code: string | null
  name: string
  category_name: string | null
  unit_name: string | null
  sellable: boolean
  purchasable: boolean
  sell_price: number
  cost_price: number
  active: boolean
  /** Inventory items: the quantity on hand (thousandths), its value, and the reorder point; null for other kinds. */
  on_hand: number | null
  stock_value: number | null
  reorder_point: number
  /** An inventory item with a reorder point whose quantity on hand is at or below it. */
  low_stock: boolean
}

export type Item = ItemSummary & {
  category_id: number | null
  unit_id: number | null
  sell_account_id: number | null
  sell_account_name: string | null
  sell_tax_id: number | null
  sell_tax_name: string | null
  sell_description: string
  cost_account_id: number | null
  cost_account_name: string | null
  purchase_tax_id: number | null
  purchase_tax_name: string | null
  purchase_description: string
  /** The inventory account and the cost-of-goods-sold account of an inventory item (null for other kinds). */
  inventory_account_id: number | null
  inventory_account_name: string | null
  cogs_account_id: number | null
  cogs_account_name: string | null
  /** Thousandths: the stock level the low-stock list warns at. */
  reorder_point: number
  /** The item has stock movements (opening stock counts): its inventory account is locked. */
  has_movements: boolean
  /** Entries that mention the item: above 0, the item can only be deactivated and its kind is nearly fixed. */
  used: number
  version: number
  created_at: string
  updated_at: string
}

export type ItemInput = {
  kind: ItemKind
  /** '' for none. */
  code: string
  name: string
  categoryId: number | null
  unitId: number | null
  sellable: boolean
  purchasable: boolean
  sellPrice: number
  sellAccountId: number | null
  sellTaxId: number | null
  sellDescription: string
  costPrice: number
  costAccountId: number | null
  purchaseTaxId: number | null
  purchaseDescription: string
  /** Inventory items only; null takes the system account. */
  inventoryAccountId: number | null
  cogsAccountId: number | null
  /** Thousandths. */
  reorderPoint: number
}
export type ItemUpdate = ItemInput & { version: number }

export type ItemHit = { id: number; label: string; description: string; kind: ItemKind; sellable: boolean; purchasable: boolean; sell_price: number; cost_price: number }

export type Category = { id: number; name: string; active: boolean; items: number }
export type CategoryInput = { name: string; active: boolean }
export type Unit = { id: number; name: string; items: number }
export type UnitInput = { name: string }

/** rate in hundredths of a percent (1100 = 11%). `output_account_id` null: the system PPN Keluaran account; `input_account_id` null: PPN Masukan. */
export type TaxRate = {
  id: number
  name: string
  code: string
  rate: number
  kind: 'output' | 'input' | 'both'
  output_account_id: number | null
  input_account_id: number | null
  active: boolean
  is_default: boolean
  /** Items that use the rate: above 0, it can be deactivated but not deleted. */
  used: number
  output_account_name: string | null
  input_account_name: string | null
}

export type TaxRateInput = {
  name: string
  code: string
  /** Hundredths of a percent. */
  rate: number
  kind: TaxRate['kind']
  outputAccountId: number | null
  inputAccountId: number | null
  isDefault: boolean
}

/** Validates a tax rate form. Names, codes, accounts, and use are checked on the server. */
export function parseTaxRate(value: unknown): TaxRateInput | FieldError {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'Data tidak valid.' }
  const v = value as Record<string, unknown>
  const name = typeof v.name === 'string' ? v.name.trim() : ''
  if (name.length < 1 || name.length > 60) return { error: 'Nama wajib, maks. 60 karakter.', field: 'name' }
  const code = typeof v.code === 'string' ? v.code.trim() : ''
  if (!/^[\w.\-]{1,20}$/.test(code)) return { error: 'Kode 1–20 karakter: huruf, angka, titik, strip.', field: 'code' }
  if (typeof v.rate !== 'number' || !Number.isInteger(v.rate) || v.rate < 0 || v.rate > 10_000) return { error: 'Tarif harus 0 sampai 100%.', field: 'rate' }
  if (v.kind !== 'output' && v.kind !== 'input' && v.kind !== 'both') return { error: 'Pilih jenis tarif.', field: 'kind' }
  for (const key of ['outputAccountId', 'inputAccountId']) {
    if (v[key] !== undefined && v[key] !== null && !positiveId(v[key])) return { error: 'Akun tidak valid.', field: key }
  }
  if (v.isDefault !== undefined && typeof v.isDefault !== 'boolean') return { error: 'Data tidak valid.', field: 'isDefault' }
  return { name, code, rate: v.rate, kind: v.kind, outputAccountId: (v.outputAccountId ?? null) as number | null, inputAccountId: (v.inputAccountId ?? null) as number | null, isDefault: v.isDefault === true }
}

const positiveId = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value > 0

/** Validates an item form. Names, accounts, taxes, and the kind rules are checked on the server. */
export function parseItem(value: unknown): ItemInput | FieldError {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'Data tidak valid.' }
  const v = value as Record<string, unknown>
  const text = (key: string) => (typeof v[key] === 'string' ? (v[key] as string).trim() : v[key] === undefined || v[key] === null ? '' : null)
  if (v.kind !== 'service' && v.kind !== 'non_inventory' && v.kind !== 'inventory') return { error: 'Pilih jenis barang.', field: 'kind' }
  const name = text('name')
  if (name === null || name.length < 1 || name.length > 120) return { error: 'Nama wajib, maks. 120 karakter.', field: 'name' }
  const code = text('code')
  if (code === null || (code !== '' && !/^[\w.\-/]{1,30}$/.test(code))) return { error: 'Kode 1–30 karakter: huruf, angka, titik, strip, garis miring.', field: 'code' }
  const sellDescription = text('sellDescription')
  if (sellDescription === null || sellDescription.length > 1000) return { error: 'Deskripsi penjualan maks. 1000 karakter.', field: 'sellDescription' }
  const purchaseDescription = text('purchaseDescription')
  if (purchaseDescription === null || purchaseDescription.length > 1000) return { error: 'Deskripsi pembelian maks. 1000 karakter.', field: 'purchaseDescription' }
  for (const key of ['categoryId', 'unitId', 'sellAccountId', 'sellTaxId', 'costAccountId', 'purchaseTaxId', 'inventoryAccountId', 'cogsAccountId']) {
    if (v[key] !== undefined && v[key] !== null && !positiveId(v[key])) return { error: 'Pilihan tidak valid.', field: key }
  }
  for (const key of ['sellable', 'purchasable']) {
    if (typeof v[key] !== 'boolean') return { error: 'Data tidak valid.', field: key }
  }
  for (const [key, label] of [['sellPrice', 'Harga jual'], ['costPrice', 'Harga beli']] as const) {
    const price = v[key] ?? 0
    if (typeof price !== 'number' || !Number.isSafeInteger(price) || price < 0) return { error: `${label} tidak valid.`, field: key }
  }
  const reorderPoint = v.reorderPoint ?? 0
  if (typeof reorderPoint !== 'number' || !Number.isSafeInteger(reorderPoint) || reorderPoint < 0) return { error: 'Batas stok menipis tidak valid.', field: 'reorderPoint' }
  const id = (key: string) => (v[key] ?? null) as number | null
  return {
    kind: v.kind, code, name, categoryId: id('categoryId'), unitId: id('unitId'),
    sellable: v.sellable as boolean, purchasable: v.purchasable as boolean,
    sellPrice: (v.sellPrice ?? 0) as number, sellAccountId: id('sellAccountId'), sellTaxId: id('sellTaxId'), sellDescription,
    costPrice: (v.costPrice ?? 0) as number, costAccountId: id('costAccountId'), purchaseTaxId: id('purchaseTaxId'), purchaseDescription,
    inventoryAccountId: id('inventoryAccountId'), cogsAccountId: id('cogsAccountId'), reorderPoint,
  }
}

export function parseItemUpdate(value: unknown): ItemUpdate | FieldError {
  const input = parseItem(value)
  if ('error' in input) return input
  const { version } = value as Record<string, unknown>
  if (!positiveId(version)) return { error: 'Versi tidak valid.', field: 'version' }
  return { ...input, version: version as number }
}

/** A category or unit form: a name of 1 to 60 characters (categories also take `active`). */
export function parseName(value: unknown, noun: string): { name: string; active: boolean } | FieldError {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'Data tidak valid.' }
  const { name, active = true } = value as Record<string, unknown>
  if (typeof name !== 'string' || name.trim().length < 1 || name.trim().length > 60) return { error: `Nama ${noun} wajib, maks. 60 karakter.`, field: 'name' }
  if (typeof active !== 'boolean') return { error: 'Data tidak valid.', field: 'active' }
  return { name: name.trim(), active }
}

/** One pasted item: every cell as text. */
export type ItemImportRecord = { code: string; name: string; kind: string; category: string; unit: string; sellPrice: string; sellAccount: string; costPrice: string; costAccount: string; tax: string }

/** `{ records: [...] }` of an items import: at most 1000 rows of text cells. */
export function parseItemImport(value: unknown): ItemImportRecord[] | FieldError {
  const records = value && typeof value === 'object' ? (value as { records?: unknown }).records : undefined
  if (!Array.isArray(records) || records.length === 0) return { error: 'Tidak ada baris untuk diimpor.' }
  if (records.length > IMPORT_MAX_ROWS) return { error: `Paling banyak ${IMPORT_MAX_ROWS} baris sekali impor.` }
  const text = (cell: unknown) => typeof cell === 'string' ? cell : cell === undefined || cell === null ? '' : String(cell)
  const rows: ItemImportRecord[] = []
  for (const record of records) {
    if (!record || typeof record !== 'object' || Array.isArray(record)) return { error: 'Data tidak valid.' }
    const r = record as Record<string, unknown>
    rows.push({ code: text(r.code), name: text(r.name), kind: text(r.kind), category: text(r.category), unit: text(r.unit), sellPrice: text(r.sellPrice), sellAccount: text(r.sellAccount),
      costPrice: text(r.costPrice), costAccount: text(r.costAccount), tax: text(r.tax) })
  }
  return rows
}

const KIND_WORDS: Record<string, ItemKind> = {
  jasa: 'service', service: 'service', layanan: 'service',
  nonpersediaan: 'non_inventory', noninventory: 'non_inventory', barang: 'non_inventory',
  persediaan: 'inventory', inventory: 'inventory',
}
/** A kind from what someone types in an import ("Jasa", "Non-persediaan", "barang"). */
export const findItemKind = (text: string): ItemKind | undefined => KIND_WORDS[text.toLowerCase().replace(/[^a-z]/g, '')]
