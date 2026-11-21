// Shared by client and server: no React, Hono, or database imports.
import { isDate, parseOpening, type FieldError, type OpeningBalances, type OpeningLine } from '@/features/ledger/contract'

/** The account an adjustment and a purchase return's difference post against (chosen on /admin/inventory). */
export type InventoryAccounts = {
  adjustmentAccountId: number | null
  /** The template's `5-10200 Penyesuaian Persediaan`, used while nothing is chosen, or null when the book has none. */
  adjustmentFallbackId: number | null
}
export type InventoryAccountsInput = { adjustmentAccountId: number | null }

const positiveId = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value > 0

export function parseInventoryAccounts(value: unknown): InventoryAccountsInput | FieldError {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'Data tidak valid.' }
  const { adjustmentAccountId } = value as Record<string, unknown>
  if (adjustmentAccountId !== null && !positiveId(adjustmentAccountId)) return { error: 'Akun penyesuaian tidak valid.', field: 'adjustmentAccountId' }
  return { adjustmentAccountId: adjustmentAccountId as number | null }
}

// ---- Opening stock ----

/** One item's stock on the books start date: quantity in thousandths, value in the base currency's minor unit. */
export type OpeningStockLine = { itemId: number; quantity: number; value: number }
export type OpeningStockInput = { version: number | null; lines: OpeningStockLine[] }
/** The saved opening stock with the items' names, and the version of the opening journal it is saved under. */
export type OpeningStock = {
  date: string
  version: number | null
  lines: (OpeningStockLine & { name: string; code: string | null; unit_name: string | null; account_id: number; account_name: string })[]
}

/** `{ version, lines: [{ itemId, quantity, value }] }`: every item with opening stock; one left out has none. */
export function parseOpeningStock(value: unknown): OpeningStockInput | FieldError {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'Data tidak valid.' }
  const { version, lines } = value as Record<string, unknown>
  if (version !== null && !positiveId(version)) return { error: 'Versi tidak valid.', field: 'version' }
  if (!Array.isArray(lines) || lines.length > 5000) return { error: 'Data tidak valid.', field: 'lines' }
  const parsed: OpeningStockLine[] = []
  for (const [index, line] of lines.entries()) {
    if (!line || typeof line !== 'object' || Array.isArray(line)) return { error: 'Data tidak valid.', field: `lines.${index}` }
    const { itemId, quantity, value: amount } = line as Record<string, unknown>
    if (!positiveId(itemId)) return { error: 'Pilih barangnya.', field: `lines.${index}.itemId` }
    if (typeof quantity !== 'number' || !Number.isSafeInteger(quantity) || quantity <= 0) return { error: 'Jumlah harus lebih dari nol.', field: `lines.${index}.quantity` }
    if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount < 0) return { error: 'Nilai tidak valid.', field: `lines.${index}.value` }
    parsed.push({ itemId: itemId as number, quantity, value: amount })
  }
  return { version: version as number | null, lines: parsed }
}

/**
 * The opening balance screen's one save: the plain balances (`ledger`'s lines) and the opening stock, each null when it
 * did not change, saved together under the opening journal's `version`.
 */
export type OpeningSaveInput = { version: number | null; balances: OpeningLine[] | null; stock: OpeningStockLine[] | null }
export type OpeningSaved = { balances: OpeningBalances; stock: OpeningStock }

/** `{ version, balances?, stock? }`; a refusal names `balances.N.*` or `stock.N.*`. */
export function parseOpeningSave(value: unknown): OpeningSaveInput | FieldError {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'Data tidak valid.' }
  const { version = null, balances = null, stock = null } = value as Record<string, unknown>
  if (version !== null && !positiveId(version)) return { error: 'Versi tidak valid.', field: 'version' }
  const part = <T extends { lines: unknown[] }>(name: string, parsed: T | FieldError): T | FieldError =>
    'error' in parsed ? { error: parsed.error, field: parsed.field?.replace(/^lines/, name) ?? name } : parsed
  const lines = balances === null ? null : part('balances', parseOpening({ version, lines: balances }))
  if (lines && 'error' in lines) return lines
  const items = stock === null ? null : part('stock', parseOpeningStock({ version, lines: stock }))
  if (items && 'error' in items) return items
  return { version: version as number | null, balances: lines?.lines ?? null, stock: items?.lines ?? null }
}

// ---- Adjustments ----

/** `quantity`: lines change how many; `value`: lines change only the value (a revaluation, zero quantity). */
export type AdjustmentKind = 'quantity' | 'value'
/**
 * One line. `quantityChange` is signed (thousandths): negative takes stock out at the average cost, positive brings it in
 * at the average cost, or at `valueChange` (the total value of the quantity brought in) when that is given. For the
 * `value` kind the quantity is 0 and `valueChange` is signed: positive raises the item's value, negative lowers it.
 */
export type AdjustmentLineInput = { itemId: number; quantityChange: number; valueChange: number | null }
export type AdjustmentInput = {
  /** '' takes the next number of the sequence. */
  number: string
  date: string
  kind: AdjustmentKind
  /** The account the other side posts to; null takes the one chosen on /admin/inventory. */
  accountId: number | null
  reason: string
  memo: string
  lines: AdjustmentLineInput[]
  /** Needed to save over an adjustment. */
  version?: number
}

export type AdjustmentSummary = { id: number; number: string; date: string; kind: AdjustmentKind; reason: string; lines: number }
export type AdjustmentLine = {
  line_no: number
  item_id: number
  item_name: string
  unit_name: string | null
  quantity_change: number
  /** What the form asked for: null is "at the average". */
  value_change: number | null
  /** The value that moved, signed: what the stock's value changed by (null before its movement exists). */
  value_moved: number | null
}
export type Adjustment = Omit<AdjustmentSummary, 'lines'> & {
  account_id: number
  account_name: string
  memo: string
  version: number
  created_at: string
  created_by_name: string | null
  updated_at: string
  updated_by_name: string | null
  lines: AdjustmentLine[]
}

export const ADJUSTMENT_REASONS = ['Stok opname', 'Rusak', 'Hilang', 'Kedaluwarsa', 'Sampel', 'Koreksi'] as const
const MAX_LINES = 200

export function parseAdjustment(value: unknown): AdjustmentInput | FieldError {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'Data tidak valid.' }
  const v = value as Record<string, unknown>
  const text = (key: string, max: number, label: string) => {
    const t = v[key] === undefined || v[key] === null ? '' : v[key]
    return typeof t === 'string' && t.trim().length <= max ? t.trim() : { error: `${label} maks. ${max} karakter.`, field: key }
  }
  const number = text('number', 30, 'Nomor')
  if (typeof number !== 'string') return number
  const reason = text('reason', 100, 'Alasan')
  if (typeof reason !== 'string') return reason
  const memo = text('memo', 1000, 'Catatan')
  if (typeof memo !== 'string') return memo
  if (!isDate(v.date)) return { error: 'Tanggal tidak valid.', field: 'date' }
  if (v.kind !== 'quantity' && v.kind !== 'value') return { error: 'Pilih jenis penyesuaian.', field: 'kind' }
  if (v.accountId !== undefined && v.accountId !== null && !positiveId(v.accountId)) return { error: 'Akun tidak valid.', field: 'accountId' }
  if (!Array.isArray(v.lines) || v.lines.length === 0) return { error: 'Isi minimal satu baris.', field: 'lines' }
  if (v.lines.length > MAX_LINES) return { error: `Maks. ${MAX_LINES} baris.`, field: 'lines' }
  const lines: AdjustmentLineInput[] = []
  for (const [index, line] of v.lines.entries()) {
    const at = `lines.${index}`
    if (!line || typeof line !== 'object' || Array.isArray(line)) return { error: 'Baris tidak valid.', field: at }
    const { itemId, quantityChange = 0, valueChange = null } = line as Record<string, unknown>
    if (!positiveId(itemId)) return { error: 'Pilih barangnya.', field: `${at}.itemId` }
    if (typeof quantityChange !== 'number' || !Number.isSafeInteger(quantityChange)) return { error: 'Jumlah tidak valid.', field: `${at}.quantityChange` }
    if (valueChange !== null && (typeof valueChange !== 'number' || !Number.isSafeInteger(valueChange))) return { error: 'Nilai tidak valid.', field: `${at}.valueChange` }
    if (v.kind === 'value') {
      if (quantityChange !== 0) return { error: 'Penyesuaian nilai tidak mengubah jumlah.', field: `${at}.quantityChange` }
      if (valueChange === null || valueChange === 0) return { error: 'Isi perubahan nilainya.', field: `${at}.valueChange` }
    } else {
      if (quantityChange === 0) return { error: 'Isi jumlah yang bertambah atau berkurang.', field: `${at}.quantityChange` }
      if (valueChange !== null && quantityChange < 0) return { error: 'Barang yang berkurang keluar pada harga rata-rata; nilainya tidak diisi.', field: `${at}.valueChange` }
      if (valueChange !== null && valueChange < 0) return { error: 'Nilai barang yang bertambah tidak boleh negatif.', field: `${at}.valueChange` }
    }
    lines.push({ itemId: itemId as number, quantityChange, valueChange })
  }
  if (v.version !== undefined && !positiveId(v.version)) return { error: 'Versi tidak valid.', field: 'version' }
  return { number, date: v.date, kind: v.kind, accountId: (v.accountId ?? null) as number | null, reason, memo, lines, ...(v.version === undefined ? {} : { version: v.version as number }) }
}

// ---- Reports ----

/** One item on the valuation report. */
export type ValuationItem = { item_id: number; code: string | null; name: string; unit_name: string | null; quantity: number; average: number; value: number }
/** An inventory account: the items valued on it, and its ledger balance beside their total. */
export type ValuationGroup = { account_id: number; account_code: string; account_name: string; items: ValuationItem[]; value: number; ledger: number }
/** What posted to an inventory account without moving stock (entries from before F7): the cause of a difference. */
export type ValuationSource = { account_id: number; source_type: string; source_id: number; number: string | null; date: string; amount: number; memo: string }
export type Valuation = { date: string; groups: ValuationGroup[]; value: number; ledger: number; sources: ValuationSource[] }

export type StockSummaryRow = {
  item_id: number; code: string | null; name: string; unit_name: string | null
  opening_qty: number; opening_value: number; in_qty: number; in_value: number; out_qty: number; out_value: number; closing_qty: number; closing_value: number
}
export type StockSummary = { from: string; to: string; rows: StockSummaryRow[] }

export type StockMovement = {
  id: number; date: string; source_type: string; source_id: number; number: string | null
  direction: 'in' | 'out'; quantity: number; total_cost: number; qty_after: number; value_after: number
}
export type ItemMovements = {
  item: { id: number; code: string | null; name: string; unit_name: string | null }
  from: string | null; to: string | null
  opening_qty: number; opening_value: number
  rows: StockMovement[]
  /** The period had more rows than were returned (the newest are kept). */
  truncated: boolean
}
