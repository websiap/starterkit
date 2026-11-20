// The ledger entries of a document with lines, as a pure function of its totals and accounts: the shape of a sale (an
// invoice or a sales receipt). A purchase (a bill) is the same entries with every side swapped, and so is a credit
// note. Debit: where the total goes (the receivable with the customer, for an invoice; the cash or bank account, for a
// receipt) and the document discount. Credit: each line's income (before tax and before the document discount), the
// tax per rate, and a positive adjustment; a negative adjustment is a debit. Everything balances because
// `documentTotals` makes `total + discount = incomes + tax + adjustment`.
import type { DocumentTotals } from './documents'
import type { PostEntry } from './posting'

/** An entry and the document line it comes from (null for the others), so a refusal can name the line's field. */
export type DocumentEntry = PostEntry & { line: number | null }

/**
 * A line of the document. A line that moves stock (an inventory item bought or returned) says so in `inventory`: its
 * entry carries the item and the quantity, and `discountShare`, its part of the document discount, lowers the line's
 * own entry instead of posting to the discount account, so the inventory account carries the cost the movement does
 * (F7, ADR 0004).
 */
export type DocumentEntryLine = { accountId: number; description: string; inventory?: { itemId: number; quantity: number; discountShare: number } }

/** The part of the document discount that posts to the discount account: all of it, less the shares inventory lines took. */
export const discountToPost = (totals: Pick<DocumentTotals, 'discountTotal'>, lines: readonly DocumentEntryLine[]): number =>
  totals.discountTotal - lines.reduce((sum, line) => sum + (line.inventory?.discountShare ?? 0), 0)

export type DocumentEntryInput = {
  /** The document in the memos: `Faktur`, `Kuitansi`. */
  label: string
  number: string
  /** The customer the debit is for (the receivable of an invoice); null for a sale that is paid at once. */
  contactId: number | null
  totals: DocumentTotals
  lines: readonly DocumentEntryLine[]
  /** The account and name of each tax rate (by rate, hundredths of a percent) the invoice charges. */
  taxAccounts: ReadonlyMap<number, { accountId: number; name: string }>
  accounts: {
    /** Receives the total: the receivable, or the cash or bank account of a receipt. */
    debit: number
    /** Needed only when part of the document discount posts to it (`discountToPost`). */
    discount: number | null
    /** Needed only when the invoice has an adjustment. */
    rounding: number | null
  }
}

export function documentEntries({ label, number, contactId, totals, lines, taxAccounts, accounts }: DocumentEntryInput): DocumentEntry[] {
  const lower = label.toLowerCase()
  const entries: DocumentEntry[] = [{ accountId: accounts.debit, debit: totals.total, credit: 0, ...(contactId === null ? {} : { contactId }), memo: `${label} ${number}`, line: null }]
  const discount = discountToPost(totals, lines)
  if (discount > 0) {
    if (accounts.discount === null) throw new Error('The invoice has a discount but no discount account was given.')
    entries.push({ accountId: accounts.discount, debit: discount, credit: 0, memo: `Diskon ${lower} ${number}`, line: null })
  }
  lines.forEach((line, index) => entries.push({
    accountId: line.accountId, debit: 0, credit: totals.nets[index]! - (line.inventory?.discountShare ?? 0), memo: line.description || `${label} ${number}`, line: index,
    ...(line.inventory ? { itemId: line.inventory.itemId, quantity: line.inventory.quantity } : {}),
  }))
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

/** The same entries with every side swapped: a bill, a credit note. */
export const swapSides = (entries: DocumentEntry[]): DocumentEntry[] => entries.map((entry) => ({ ...entry, debit: entry.credit, credit: entry.debit }))
