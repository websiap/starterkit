// The printed voucher of a cash or bank transaction (A4): BUKTI KAS MASUK, BUKTI KAS KELUAR, or BUKTI TRANSFER. Pure;
// the layout is `ledger/voucher-print.ts`.
import type { PrintFormat, PrintParty } from '@/features/ledger/document-print'
import type { BusinessProfile } from '@/features/ledger/profile'
import { voucherPrintHtml, type VoucherSpec } from '@/features/ledger/voucher-print'
import { isIncoming, KIND_LABELS, type BankTransaction } from './contract'

type Words = Pick<VoucherSpec, 'title' | 'partyLabel' | 'sourceLabel' | 'rowsHeader' | 'totalLabel' | 'signatures'>

const IN: Words = { title: 'BUKTI KAS MASUK', partyLabel: 'Diterima dari', sourceLabel: 'Diterima di', rowsHeader: 'Penerimaan untuk', totalLabel: 'Total diterima', signatures: ['Dibuat oleh', 'Disetujui oleh', 'Disetor oleh'] }
const OUT: Words = { title: 'BUKTI KAS KELUAR', partyLabel: 'Dibayarkan kepada', sourceLabel: 'Dibayar dari', rowsHeader: 'Pengeluaran untuk', totalLabel: 'Total dibayar', signatures: ['Dibuat oleh', 'Disetujui oleh', 'Diterima oleh'] }
const TRANSFER: Words = { title: 'BUKTI TRANSFER', partyLabel: '', sourceLabel: 'Dari', rowsHeader: 'Dipindahkan ke', totalLabel: 'Jumlah dipindahkan', signatures: ['Dibuat oleh', 'Disetujui oleh'] }

export function transactionPrintHtml({ transaction, profile, party }: { transaction: BankTransaction; profile: BusinessProfile; party: PrintParty }, fmt: PrintFormat): string {
  const transfer = transaction.kind === 'transfer'
  const words = transfer ? TRANSFER : isIncoming(transaction.kind) ? IN : OUT
  const row = transfer
    ? { label: transaction.counter_account_name, ...(transaction.memo ? { sub: transaction.memo } : {}), amount: transaction.amount }
    : { label: transaction.memo || KIND_LABELS[transaction.kind], sub: transaction.counter_account_name, amount: transaction.amount }
  return voucherPrintHtml({
    ...words, number: transaction.number, partyName: transfer ? '' : transaction.contact_name ?? '',
    dates: [['Tanggal', fmt.date(transaction.date)], ['Jenis', KIND_LABELS[transaction.kind]]], reference: transaction.reference,
    sourceName: transaction.account_name, rows: [row], total: transaction.amount, currency: transaction.currency_code, notes: '',
  }, { profile, party: transfer ? { address: '', npwp: '', phone: '' } : party }, fmt)
}

/** The title of the print window and the file name a browser offers when saving as PDF. */
export const transactionPrintTitle = (transaction: { number: string; contact_name: string | null }, business: string) => [transaction.number, transaction.contact_name, business].filter(Boolean).join(' ')
