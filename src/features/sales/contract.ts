// Shapes and validation shared by the sales plugin's server, routes, and pages. Pure.
import type { FieldError } from '@/features/ledger/contract'

/** The accounts sales documents post to besides each line's own. A null id means "not chosen": the fallback is used. */
export type SalesAccounts = {
  discountAccountId: number | null
  writeOffAccountId: number | null
  /** The template account (`4-10200`, `6-10900`) used while nothing is chosen, or null when there is none to use. */
  discountFallbackId: number | null
  writeOffFallbackId: number | null
}
export type SalesAccountsInput = { discountAccountId: number | null; writeOffAccountId: number | null }

/** Which sales account: the document discount (a contra-income account) or the bad-debt write-off (an expense). */
export type SalesAccountKind = 'discount' | 'writeOff'

const positiveId = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value > 0

export function parseSalesAccounts(value: unknown): SalesAccountsInput | FieldError {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'Data tidak valid.' }
  const { discountAccountId, writeOffAccountId } = value as Record<string, unknown>
  if (discountAccountId !== null && !positiveId(discountAccountId)) return { error: 'Akun diskon tidak valid.', field: 'discountAccountId' }
  if (writeOffAccountId !== null && !positiveId(writeOffAccountId)) return { error: 'Akun penghapusan piutang tidak valid.', field: 'writeOffAccountId' }
  return { discountAccountId: discountAccountId as number | null, writeOffAccountId: writeOffAccountId as number | null }
}
