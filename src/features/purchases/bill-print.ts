// The printed bill (A4), for the files: business and logo, vendor, lines, totals, notes, footer. Pure; the layout is
// `ledger/document-print.ts`. Every value is escaped.
import { documentPrintHtml, type PrintFormat, type PrintParty } from '@/features/ledger/document-print'
import type { BusinessProfile } from '@/features/ledger/profile'
import type { Bill } from './contract'

/** The bill as HTML for a print window. */
export function billPrintHtml({ bill, profile, vendor }: { bill: Bill; profile: BusinessProfile; vendor: PrintParty }, fmt: PrintFormat): string {
  const settled = bill.paid_total + bill.credited_total
  const money = (value: number) => fmt.money(value)
  const after: [string, string, string][] = bill.status !== 'draft' && settled > 0 ? [
    ...(bill.paid_total > 0 ? [['Dibayar', `−${money(bill.paid_total)}`, ''] as [string, string, string]] : []),
    ...(bill.credited_total > 0 ? [['Dikreditkan', `−${money(bill.credited_total)}`, ''] as [string, string, string]] : []),
    ['Sisa tagihan', money(bill.balance), 'due'],
  ] : []
  return documentPrintHtml({
    title: 'TAGIHAN PEMBELIAN', partyLabel: 'Dari', number: bill.number, stamp: bill.status === 'draft' ? 'DRAF' : bill.status === 'paid' ? 'LUNAS' : '', customerName: bill.contact_name,
    dates: [['Tanggal', fmt.date(bill.date)], ['Jatuh tempo', fmt.date(bill.due_date)]], reference: bill.vendor_reference, referenceLabel: 'No. faktur pemasok', currency: bill.currency_code,
    lines: bill.lines, totals: bill.totals, discountKind: bill.discount_kind, discountValue: bill.discount_value, notes: bill.notes, terms: '',
    after, showBank: false,
  }, { profile, customer: vendor }, fmt)
}

/** The title of the print window and the file name a browser offers when saving as PDF. */
export const billPrintTitle = (bill: { number: string; contact_name: string }, business: string) => [bill.number, bill.contact_name, business].filter(Boolean).join(' ')
