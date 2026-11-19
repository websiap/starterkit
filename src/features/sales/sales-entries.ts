// The ledger entries of a sale (an invoice or a sales receipt), as a pure function of its totals and accounts.
// Debit: where the total goes (the receivable with the customer, for an invoice; the cash or bank account, for a
// receipt) and the document discount. Credit: each line's income (before tax and before the document discount), the
// tax per rate, and a positive adjustment; a negative adjustment is a debit. Everything balances because
// `documentTotals` makes `total + discount = incomes + tax + adjustment`.
import type { DocumentTotals } from '@/features/ledger/documents'
import type { PostEntry } from '@/features/ledger/posting'

/** An entry and the document line it comes from (null for the others), so a refusal can name the line's field. */
export type InvoiceEntry = PostEntry & { line: number | null }

export type SalesEntryInput = {
  /** The document in the memos: `Faktur`, `Kuitansi`. */
  label: string
  number: string
  /** The customer the debit is for (the receivable of an invoice); null for a sale that is paid at once. */
  contactId: number | null
  totals: DocumentTotals
  lines: readonly { accountId: number; description: string }[]
  /** The account and name of each tax rate (by rate, hundredths of a percent) the invoice charges. */
  taxAccounts: ReadonlyMap<number, { accountId: number; name: string }>
  accounts: {
    /** Receives the total: the receivable, or the cash or bank account of a receipt. */
    debit: number
    /** Needed only when the invoice has a document discount. */
    discount: number | null
    /** Needed only when the invoice has an adjustment. */
    rounding: number | null
  }
}

export function salesEntries({ label, number, contactId, totals, lines, taxAccounts, accounts }: SalesEntryInput): InvoiceEntry[] {
  const lower = label.toLowerCase()
  const entries: InvoiceEntry[] = [{ accountId: accounts.debit, debit: totals.total, credit: 0, ...(contactId === null ? {} : { contactId }), memo: `${label} ${number}`, line: null }]
  if (totals.discountTotal > 0) {
    if (accounts.discount === null) throw new Error('The invoice has a discount but no discount account was given.')
    entries.push({ accountId: accounts.discount, debit: totals.discountTotal, credit: 0, memo: `Diskon ${lower} ${number}`, line: null })
  }
  lines.forEach((line, index) => entries.push({ accountId: line.accountId, debit: 0, credit: totals.nets[index]!, memo: line.description || `${label} ${number}`, line: index }))
  for (const group of totals.groups) {
    const tax = taxAccounts.get(group.rate)
    if (!tax) throw new Error(`No tax account for rate ${group.rate}.`)
    entries.push({ accountId: tax.accountId, debit: 0, credit: group.tax, memo: `${tax.name} ${lower} ${number}`, line: null })
  }
  if (totals.adjustment !== 0) {
    if (accounts.rounding === null) throw new Error('The invoice has an adjustment but no rounding account was given.')
    entries.push({ accountId: accounts.rounding, debit: Math.max(0, -totals.adjustment), credit: Math.max(0, totals.adjustment), memo: `Penyesuaian ${lower} ${number}`, line: null })
  }
  return entries
}

/**
 * The entries of a credit note: those of the sale it reverses with every side swapped, so income, tax, and the
 * discount are put back and the customer's receivable is credited. `accounts.debit` is the receivable.
 */
export function creditNoteEntries(input: Omit<SalesEntryInput, 'label'>): InvoiceEntry[] {
  return salesEntries({ ...input, label: 'Nota kredit' }).map((entry) => ({ ...entry, debit: entry.credit, credit: entry.debit }))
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
