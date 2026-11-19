// The ledger entries of the sales documents. The core (`documentEntries`, in the ledger plugin) is shared with the
// purchases; this adds what only sales has: credit notes, refunds, and write-offs.
import { documentEntries, swapSides, type DocumentEntry, type DocumentEntryInput } from '@/features/ledger/document-entries'
import type { PostEntry } from '@/features/ledger/posting'

/** An entry and the document line it comes from (null for the others), so a refusal can name the line's field. */
export type InvoiceEntry = DocumentEntry
export type SalesEntryInput = DocumentEntryInput

/** The entries of an invoice or a sales receipt: Dr the receivable (or the cash account) and the discount; Cr each line's income, the tax, and a positive adjustment. */
export const salesEntries = documentEntries

/**
 * The entries of a credit note: those of the sale it reverses with every side swapped, so income, tax, and the
 * discount are put back and the customer's receivable is credited. `accounts.debit` is the receivable.
 */
export function creditNoteEntries(input: Omit<SalesEntryInput, 'label'>): InvoiceEntry[] {
  return swapSides(documentEntries({ ...input, label: 'Nota kredit' }))
}

/** Paying back what a credit note left over: the receivable is debited (the customer is owed less) and the cash or bank account credited. */
export function refundEntries({ number, contactId, amount, accountId, receivableId }: { number: string; contactId: number; amount: number; accountId: number; receivableId: number }): PostEntry[] {
  return [
    { accountId: receivableId, debit: amount, credit: 0, contactId, memo: `Pengembalian ${number}` },
    { accountId, debit: 0, credit: amount, memo: `Pengembalian ${number}` },
  ]
}

/** Writing off a bad debt: the expense account is debited and the customer's receivable credited. */
export function writeOffEntries({ number, contactId, amount, accountId, receivableId, memo }: { number: string; contactId: number; amount: number; accountId: number; receivableId: number; memo: string }): PostEntry[] {
  const text = memo ? `Penghapusan piutang ${number}: ${memo}` : `Penghapusan piutang ${number}`
  return [
    { accountId, debit: amount, credit: 0, memo: text },
    { accountId: receivableId, debit: 0, credit: amount, contactId, memo: text },
  ]
}
