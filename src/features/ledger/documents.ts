// What every sales and purchase document shares: the totals computed from its lines (R-MONEY-3), the document
// discount and how it reaches the tax, the validation of lines, and due dates. Pure, so the browser previews with the
// same code the server uses. `sales` and `purchases` both use it, which is why it lives in `ledger`.
import type { FieldError } from './contract'
import { divRound, lineAmount, taxGroups, type TaxGroup } from './money'

export const DOCUMENT_MAX_LINES = 500

export type DiscountKind = 'percent' | 'amount'
/** A line as the form sends it. The server resolves `taxRateId` to a rate (hundredths of a percent) for the totals. */
export type DocLineInput = {
  itemId: number | null; description: string; accountId: number; quantity: number; unitPrice: number; discountRate: number; taxRateId: number | null
  /** Credit notes and vendor credits: the line moves its goods back ("kembalikan ke stok"); false only reduces the amount. Default true. */
  restock?: boolean
}
/** The totals block of a stored document: tax per rate and the amounts around it. */
export type DocumentTotalsBlock = Pick<DocumentTotals, 'groups' | 'netTotal' | 'taxTotal' | 'discountTotal' | 'subtotal' | 'total' | 'adjustment'>

/** A line of a stored document (invoice, estimate, receipt, credit note, bill, ...) with its account, item, and tax names. */
export type DocumentLine = {
  line_no: number
  item_id: number | null
  item_name: string | null
  /** The kind of the line's item (null without one): an inventory line's account follows the item. */
  item_kind?: 'service' | 'non_inventory' | 'inventory' | null
  description: string
  account_id: number
  account_code: string
  account_name: string
  quantity: number
  unit_price: number
  discount_rate: number
  tax_rate_id: number | null
  tax_name: string | null
  /** The rate (hundredths of a percent) the line was saved with; later changes to the tax rate do not touch it. */
  tax_rate: number
  amount: number
  /** Credit notes and vendor credits only. */
  restock?: boolean
}

/** What a document's totals need of a line: `taxRate` is 0 for a line without tax. */
export type TotalsLine = { quantity: number; unitPrice: number; discountRate: number; taxRate: number }
export type TotalsOptions = {
  /** Line amounts include their tax (`prices_include_tax`). */
  inclusive: boolean
  discountKind: DiscountKind
  /** Percent: hundredths of a percent. Amount: the currency's minor unit. */
  discountValue: number
  /** Rounding or any small correction; may be negative. */
  adjustment: number
}

export type DocumentTotals = {
  /** Each line's amount as typed (quantity × price less the line discount); includes the tax when prices do. */
  amounts: number[]
  /** Each line's income: its amount before tax and before the document discount. They add up to `netTotal + discountTotal`. */
  nets: number[]
  /**
   * Each line's share of the document discount (they add up to `discountTotal`): what its cost is lowered by when the
   * discount reaches an inventory account. A line's cost is `nets[i] - discountShares[i]`, before tax also when prices
   * include it. The discount is split across the tax rates first, then across each rate's lines by their amounts.
   */
  discountShares: number[]
  /** The sum of `amounts`. */
  subtotal: number
  /** The document discount, taken off `subtotal` (it posts to the discount account). */
  discountTotal: number
  /** Tax per rate, on the amounts after the discount. */
  groups: TaxGroup[]
  /** After the discount, before tax. */
  netTotal: number
  taxTotal: number
  adjustment: number
  /** `netTotal + taxTotal + adjustment`: the receivable or payable. */
  total: number
}

/**
 * `total` split in proportion to `weights` (non-negative), each share rounded down; what is left over goes to the
 * largest weight (the first, on a tie), so the shares add up to `total` exactly.
 */
export function splitProportional(total: number, weights: readonly number[]): number[] {
  const sum = weights.reduce((acc, weight) => acc + BigInt(weight), 0n)
  if (total === 0) return weights.map(() => 0)
  if (sum === 0n) throw new RangeError('Tidak ada dasar untuk membagi.')
  const shares = weights.map((weight) => Number((BigInt(total) * BigInt(weight)) / sum))
  let largest = 0
  weights.forEach((weight, index) => { if (weight > weights[largest]!) largest = index })
  shares[largest]! += total - shares.reduce((acc, share) => acc + share, 0)
  return shares
}

/**
 * A document's totals. The document discount is split across the tax rates in proportion to each rate's lines, so
 * the tax base (DPP) and PPN are those of the discounted amounts, then tax is rounded once per rate (`taxGroups`).
 * Throws RangeError (Indonesian message) for a discount above the subtotal, a bad tax rate, or a negative total.
 */
export function documentTotals(lines: readonly TotalsLine[], options: TotalsOptions): DocumentTotals {
  const { inclusive, discountKind, discountValue, adjustment } = options
  if (!Number.isSafeInteger(adjustment)) throw new RangeError('Penyesuaian tidak valid.')
  if (!Number.isSafeInteger(discountValue) || discountValue < 0) throw new RangeError('Diskon tidak valid.')
  if (discountKind === 'percent' && discountValue > 10_000) throw new RangeError('Diskon maks. 100%.')

  const amounts = lines.map((line) => lineAmount(line.quantity, line.unitPrice, line.discountRate))
  const subtotal = amounts.reduce((sum, amount) => sum + amount, 0)
  const discountTotal = discountKind === 'percent' ? Number(divRound(BigInt(subtotal) * BigInt(discountValue), 10_000n)) : discountValue
  if (discountTotal > subtotal) throw new RangeError('Diskon melebihi subtotal.')

  const rates = [...new Set(lines.map((line) => line.taxRate))].sort((a, b) => a - b)
  const sums = rates.map((rate) => lines.reduce((sum, line, index) => sum + (line.taxRate === rate ? amounts[index]! : 0), 0))
  const shares = splitProportional(discountTotal, sums)
  const tax = taxGroups(rates.map((rate, index) => ({ rate, amount: sums[index]! - shares[index]! })), inclusive)

  const nets = lines.map(() => 0)
  const discountShares = lines.map(() => 0)
  rates.forEach((rate, index) => {
    const taxHere = tax.groups.find((group) => group.rate === rate)?.tax ?? 0
    const base = sums[index]! - shares[index]! - (inclusive ? taxHere : 0)
    const indexes = lines.flatMap((line, at) => (line.taxRate === rate ? [at] : []))
    const split = splitProportional(base + shares[index]!, indexes.map((at) => amounts[at]!))
    indexes.forEach((at, position) => { nets[at] = split[position]! })
    const lineShares = splitProportional(shares[index]!, indexes.map((at) => amounts[at]!))
    indexes.forEach((at, position) => { discountShares[at] = lineShares[position]! })
  })

  const total = tax.total + adjustment
  if (total < 0) throw new RangeError('Total tidak boleh negatif.')
  return { amounts, nets, discountShares, subtotal, discountTotal, groups: tax.groups, netTotal: tax.net, taxTotal: tax.tax, adjustment, total }
}

// ---- Dates ----

/** `date` (`YYYY-MM-DD`) plus `days`, for due dates from payment terms. */
export function addDays(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number]
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10)
}

// ---- Validation of the form's shape ----

const positiveId = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value > 0
const nonNegative = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

/**
 * Validates the lines of a document form (any number from 1 to 500). Whether the account, item, and tax rate exist,
 * and the totals, are checked on the server.
 */
export function parseDocumentLines(value: unknown, field = 'lines'): DocLineInput[] | FieldError {
  if (!Array.isArray(value) || value.length === 0) return { error: 'Isi minimal satu baris.', field }
  if (value.length > DOCUMENT_MAX_LINES) return { error: `Maks. ${DOCUMENT_MAX_LINES} baris.`, field }
  const lines: DocLineInput[] = []
  for (const [index, line] of value.entries()) {
    const at = `${field}.${index}`
    if (!line || typeof line !== 'object') return { error: 'Baris tidak valid.', field: at }
    const { itemId = null, description = '', accountId, quantity, unitPrice, discountRate = 0, taxRateId = null, restock = true } = line as Record<string, unknown>
    if (itemId !== null && !positiveId(itemId)) return { error: 'Barang tidak valid.', field: `${at}.itemId` }
    if (typeof description !== 'string' || description.length > 500) return { error: 'Deskripsi maks. 500 karakter.', field: `${at}.description` }
    if (!positiveId(accountId)) return { error: 'Pilih akun.', field: `${at}.accountId` }
    if (!positiveId(quantity)) return { error: 'Jumlah harus lebih dari nol.', field: `${at}.quantity` }
    if (!nonNegative(unitPrice)) return { error: 'Harga tidak valid.', field: `${at}.unitPrice` }
    if (!nonNegative(discountRate) || discountRate > 10_000) return { error: 'Diskon baris harus 0 sampai 100%.', field: `${at}.discountRate` }
    if (taxRateId !== null && !positiveId(taxRateId)) return { error: 'Pajak tidak valid.', field: `${at}.taxRateId` }
    if (typeof restock !== 'boolean') return { error: 'Data tidak valid.', field: `${at}.restock` }
    lines.push({ itemId: itemId as number | null, description: description.trim(), accountId: accountId as number, quantity: quantity as number, unitPrice: unitPrice as number, discountRate: discountRate as number, taxRateId: taxRateId as number | null, ...(restock ? {} : { restock: false }) })
  }
  return lines
}

/** The part of a document form every document has: lines, tax mode, document discount, and adjustment. */
export type DocumentBody = { lines: DocLineInput[]; pricesIncludeTax: boolean; discountKind: DiscountKind; discountValue: number; adjustment: number }

export function parseDocumentBody(value: Record<string, unknown>): DocumentBody | FieldError {
  const { lines, pricesIncludeTax = false, discountKind = 'percent', discountValue = 0, adjustment = 0 } = value
  const parsed = parseDocumentLines(lines)
  if ('error' in parsed) return parsed
  if (typeof pricesIncludeTax !== 'boolean') return { error: 'Pilihan harga tidak valid.', field: 'pricesIncludeTax' }
  if (discountKind !== 'percent' && discountKind !== 'amount') return { error: 'Jenis diskon tidak valid.', field: 'discountKind' }
  if (!nonNegative(discountValue)) return { error: 'Diskon tidak valid.', field: 'discountValue' }
  if (discountKind === 'percent' && discountValue > 10_000) return { error: 'Diskon maks. 100%.', field: 'discountValue' }
  if (typeof adjustment !== 'number' || !Number.isSafeInteger(adjustment)) return { error: 'Penyesuaian tidak valid.', field: 'adjustment' }
  return { lines: parsed, pricesIncludeTax, discountKind, discountValue, adjustment }
}
