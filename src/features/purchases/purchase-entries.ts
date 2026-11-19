// The ledger entries of a bill: a sale's entries with every side swapped (`ledger/document-entries.ts`). Debit: each
// line's cost (before tax and before the document discount), the tax per rate (PPN Masukan), and a positive
// adjustment. Credit: the payable with the vendor for the total, and the document discount (it lowers the cost).
import { documentEntries, swapSides, type DocumentEntry, type DocumentEntryInput } from '@/features/ledger/document-entries'
import type { PostEntry } from '@/features/ledger/posting'

export type BillEntryInput = Omit<DocumentEntryInput, 'label'>

/** `accounts.debit` is the payable (it is credited with the total). */
export function billEntries(input: BillEntryInput): DocumentEntry[] {
  return swapSides(documentEntries({ ...input, label: 'Tagihan' }))
}

/**
 * The entries of a vendor credit: those of the bill it reverses with every side swapped back, which is the shape of a
 * sale. Debit the payable with the vendor (it owes us less) and the document discount; credit each line's cost, PPN
 * Masukan per rate, and a positive adjustment. `accounts.debit` is the payable.
 */
export function vendorCreditEntries(input: BillEntryInput): DocumentEntry[] {
  return documentEntries({ ...input, label: 'Nota kredit pemasok' })
}

/** The vendor paying back what a credit left over: the cash or bank account is debited and the vendor's payable credited. */
export function vendorRefundEntries({ number, contactId, amount, accountId, payableId }: { number: string; contactId: number; amount: number; accountId: number; payableId: number }): PostEntry[] {
  return [
    { accountId, debit: amount, credit: 0, memo: `Pengembalian ${number}` },
    { accountId: payableId, debit: 0, credit: amount, contactId, memo: `Pengembalian ${number}` },
  ]
}

/**
 * The entries of an expense, paid at once: Debit each line's cost and the tax per rate (PPN Masukan); credit the cash
 * or bank account for the total. A bill's entries with the payment account in place of the payable, and no contact
 * (nothing is owed). `accounts.debit` is the payment account.
 */
export function expenseEntries(input: Omit<BillEntryInput, 'contactId'>): DocumentEntry[] {
  return swapSides(documentEntries({ ...input, contactId: null, label: 'Pengeluaran' }))
}
