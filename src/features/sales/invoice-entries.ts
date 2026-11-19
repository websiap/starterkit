// The ledger entries of an invoice (what posting writes), as a pure function of its totals and accounts.
// Debit: the receivable (the customer owes the total) and the document discount. Credit: each line's income (before
// tax and before the document discount), the tax per rate, and a positive adjustment; a negative adjustment is a
// debit. Everything balances because `documentTotals` makes `total + discount = incomes + tax + adjustment`.
import type { DocumentTotals } from '@/features/ledger/documents'
import type { PostEntry } from '@/features/ledger/posting'

/** An entry and the invoice line it comes from (null for the others), so a refusal can name the line's field. */
export type InvoiceEntry = PostEntry & { line: number | null }

export type InvoiceEntryInput = {
  number: string
  contactId: number
  totals: DocumentTotals
  lines: readonly { accountId: number; description: string }[]
  /** The account and name of each tax rate (by rate, hundredths of a percent) the invoice charges. */
  taxAccounts: ReadonlyMap<number, { accountId: number; name: string }>
  accounts: {
    receivable: number
    /** Needed only when the invoice has a document discount. */
    discount: number | null
    /** Needed only when the invoice has an adjustment. */
    rounding: number | null
  }
}

export function invoiceEntries({ number, contactId, totals, lines, taxAccounts, accounts }: InvoiceEntryInput): InvoiceEntry[] {
  const entries: InvoiceEntry[] = [{ accountId: accounts.receivable, debit: totals.total, credit: 0, contactId, memo: `Faktur ${number}`, line: null }]
  if (totals.discountTotal > 0) {
    if (accounts.discount === null) throw new Error('The invoice has a discount but no discount account was given.')
    entries.push({ accountId: accounts.discount, debit: totals.discountTotal, credit: 0, memo: `Diskon faktur ${number}`, line: null })
  }
  lines.forEach((line, index) => entries.push({ accountId: line.accountId, debit: 0, credit: totals.nets[index]!, memo: line.description || `Faktur ${number}`, line: index }))
  for (const group of totals.groups) {
    const tax = taxAccounts.get(group.rate)
    if (!tax) throw new Error(`No tax account for rate ${group.rate}.`)
    entries.push({ accountId: tax.accountId, debit: 0, credit: group.tax, memo: `${tax.name} faktur ${number}`, line: null })
  }
  if (totals.adjustment !== 0) {
    if (accounts.rounding === null) throw new Error('The invoice has an adjustment but no rounding account was given.')
    entries.push({ accountId: accounts.rounding, debit: Math.max(0, -totals.adjustment), credit: Math.max(0, totals.adjustment), memo: `Penyesuaian faktur ${number}`, line: null })
  }
  return entries
}
