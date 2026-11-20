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
