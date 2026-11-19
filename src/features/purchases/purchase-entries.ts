// The ledger entries of a bill: a sale's entries with every side swapped (`ledger/document-entries.ts`). Debit: each
// line's cost (before tax and before the document discount), the tax per rate (PPN Masukan), and a positive
// adjustment. Credit: the payable with the vendor for the total, and the document discount (it lowers the cost).
import { documentEntries, swapSides, type DocumentEntry, type DocumentEntryInput } from '@/features/ledger/document-entries'

export type BillEntryInput = Omit<DocumentEntryInput, 'label'>

/** `accounts.debit` is the payable (it is credited with the total). */
export function billEntries(input: BillEntryInput): DocumentEntry[] {
  return swapSides(documentEntries({ ...input, label: 'Tagihan' }))
}
