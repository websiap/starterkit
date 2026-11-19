// The printed cash-out voucher of a payment made (A4). Pure; the layout is `ledger/voucher-print.ts`.
import type { PrintFormat, PrintParty } from '@/features/ledger/document-print'
import type { BusinessProfile } from '@/features/ledger/profile'
import { voucherPrintHtml } from '@/features/ledger/voucher-print'
import type { PaymentMade } from './contract'

/** What was paid and for what: each bill or the opening balance, what was left as credit with the vendor, and the bank's fee (the total is what left the account). */
export function paymentMadePrintHtml({ payment, profile, vendor }: { payment: PaymentMade; profile: BusinessProfile; vendor: PrintParty }, fmt: PrintFormat): string {
  const rows = [
    ...payment.allocations.map((allocation) => ({ label: allocation.bill_id === null ? 'Saldo awal' : `Tagihan ${allocation.bill_number}`, amount: allocation.amount })),
    ...(payment.unapplied > 0 ? [{ label: 'Kredit di pemasok', sub: 'Belum dialokasikan ke tagihan', amount: payment.unapplied }] : []),
    ...(payment.fee > 0 ? [{ label: 'Biaya bank', sub: payment.fee_account_name ?? undefined, amount: payment.fee }] : []),
  ]
  return voucherPrintHtml({
    title: 'BUKTI PEMBAYARAN', number: payment.number, partyLabel: 'Dibayarkan kepada', partyName: payment.contact_name,
    dates: [['Tanggal', fmt.date(payment.date)]], reference: payment.reference, sourceLabel: 'Dibayar dari', sourceName: payment.payment_account_name,
    rowsHeader: 'Pembayaran untuk', rows, totalLabel: 'Total dibayar', total: payment.amount + payment.fee, currency: payment.currency_code, notes: payment.notes,
    signatures: ['Dibuat oleh', 'Disetujui oleh', 'Diterima oleh'],
  }, { profile, party: vendor }, fmt)
}

/** The title of the print window and the file name a browser offers when saving as PDF. */
export const paymentMadePrintTitle = (payment: { number: string; contact_name: string }, business: string) => [payment.number, payment.contact_name, business].filter(Boolean).join(' ')
