// Shared by client and server: no React, Hono, or database imports.
import type { FieldError } from '@/features/ledger/contract'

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
