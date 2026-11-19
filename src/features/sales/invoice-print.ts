// The printed invoice, estimate, receipt, and credit note (A4): the layout is `ledger/document-print.ts`. Pure, so the
// print window of the app and the public page (S8) show the same document. Every value is escaped.
import type { BusinessProfile } from '@/features/ledger/profile'
import { documentPrintHtml, type PrintFormat, type PrintParty, type PrintSpec } from '@/features/ledger/document-print'
import type { CreditNote, Estimate, Invoice, Receipt } from './contract'


/**
 * What the customer is still asked to pay: the balance with write-offs added back. A write-off is the business's own
 * judgement that the debt is bad; the customer still owes it, so nothing the customer sees (print, public page,
 * WhatsApp message) mentions it.
 */
export const customerOwes = (invoice: Pick<Invoice, 'balance' | 'written_off_total'>) => invoice.balance + invoice.written_off_total

/** The invoice as HTML for a print window or a page. */
export function invoicePrintHtml({ invoice, profile, customer }: { invoice: Invoice; profile: BusinessProfile; customer: PrintParty }, fmt: PrintFormat): string {
  const settled = invoice.paid_total + invoice.credited_total
  const owes = customerOwes(invoice)
  const money = (value: number) => fmt.money(value)
  const after: PrintSpec['after'] = invoice.status !== 'draft' && settled > 0 ? [
    ...(invoice.paid_total > 0 ? [['Dibayar', `−${money(invoice.paid_total)}`, ''] as [string, string, string]] : []),
    ...(invoice.credited_total > 0 ? [['Dikreditkan', `−${money(invoice.credited_total)}`, ''] as [string, string, string]] : []),
    ['Sisa tagihan', money(owes), 'due'],
  ] : []
  return documentPrintHtml({
    title: 'FAKTUR', partyLabel: 'Ditagihkan kepada', number: invoice.number, stamp: invoice.status === 'draft' ? 'DRAF' : owes === 0 ? 'LUNAS' : '', customerName: invoice.contact_name,
    dates: [['Tanggal', fmt.date(invoice.date)], ['Jatuh tempo', fmt.date(invoice.due_date)]], reference: invoice.reference, currency: invoice.currency_code,
    lines: invoice.lines, totals: invoice.totals, discountKind: invoice.discount_kind, discountValue: invoice.discount_value, notes: invoice.notes, terms: invoice.terms,
    after, showBank: owes > 0,
  }, { profile, customer }, fmt)
}

/** The estimate as HTML for a print window or a page. */
export function estimatePrintHtml({ estimate, profile, customer }: { estimate: Estimate; profile: BusinessProfile; customer: PrintParty }, fmt: PrintFormat): string {
  return documentPrintHtml({
    title: 'PENAWARAN', partyLabel: 'Untuk', number: estimate.number, stamp: estimate.status === 'draft' ? 'DRAF' : '', customerName: estimate.contact_name,
    dates: [['Tanggal', fmt.date(estimate.date)], ['Berlaku sampai', fmt.date(estimate.expiry_date)]], reference: estimate.reference, currency: estimate.currency_code,
    lines: estimate.lines, totals: estimate.totals, discountKind: estimate.discount_kind, discountValue: estimate.discount_value, notes: estimate.notes, terms: estimate.terms,
    after: [], showBank: false,
  }, { profile, customer }, fmt)
}

/** The receipt as HTML for a print window or a page. A receipt without a customer says "Pelanggan umum". */
export function receiptPrintHtml({ receipt, profile, customer }: { receipt: Receipt; profile: BusinessProfile; customer: PrintParty }, fmt: PrintFormat): string {
  return documentPrintHtml({
    title: 'KUITANSI', partyLabel: 'Diterima dari', number: receipt.number, stamp: 'LUNAS', customerName: receipt.contact_name ?? 'Pelanggan umum',
    dates: [['Tanggal', fmt.date(receipt.date)], ['Diterima di', receipt.deposit_account_name]], reference: receipt.reference, currency: receipt.currency_code,
    lines: receipt.lines, totals: receipt.totals, discountKind: receipt.discount_kind, discountValue: receipt.discount_value, notes: receipt.notes, terms: receipt.terms,
    after: [], showBank: false,
  }, { profile, customer }, fmt)
}

/** The credit note as HTML for a print window or a page, with what was applied and refunded and what is left. */
export function creditNotePrintHtml({ creditNote, profile, customer }: { creditNote: CreditNote; profile: BusinessProfile; customer: PrintParty }, fmt: PrintFormat): string {
  const money = (value: number) => fmt.money(value)
  const after: PrintSpec['after'] = creditNote.applied_total > 0 || creditNote.refunded_total > 0 ? [
    ...(creditNote.applied_total > 0 ? [['Diterapkan ke faktur', `−${money(creditNote.applied_total)}`, ''] as [string, string, string]] : []),
    ...(creditNote.refunded_total > 0 ? [['Dikembalikan', `−${money(creditNote.refunded_total)}`, ''] as [string, string, string]] : []),
    ['Sisa kredit', money(creditNote.balance), 'due'],
  ] : []
  return documentPrintHtml({
    title: 'NOTA KREDIT', partyLabel: 'Untuk', number: creditNote.number, stamp: '', customerName: creditNote.contact_name,
    dates: [['Tanggal', fmt.date(creditNote.date)]], reference: creditNote.reference, currency: creditNote.currency_code,
    lines: creditNote.lines, totals: creditNote.totals, discountKind: creditNote.discount_kind, discountValue: creditNote.discount_value, notes: creditNote.notes, terms: creditNote.terms,
    after, showBank: false,
  }, { profile, customer }, fmt)
}

/** The title of the print window and the file name a browser offers when saving as PDF. */
export const invoicePrintTitle = (document: { number: string; contact_name: string | null }, business: string) => [document.number, document.contact_name, business].filter(Boolean).join(' ')
