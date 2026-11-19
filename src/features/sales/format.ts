// How the sales documents show quantities, percentages, and status in words. Pure.
import type { InvoiceSummary } from './contract'

export { formatPercent, formatQuantity } from '@/features/ledger/document-format'

/** The status of an invoice in words: past due wins over unpaid and partly paid. */
export const invoiceStatusText = (invoice: Pick<InvoiceSummary, 'status' | 'overdue' | 'total' | 'written_off_total'>) =>
  invoice.status === 'draft' ? 'Draf' : invoice.status === 'paid' ? (invoice.total > 0 && invoice.written_off_total === invoice.total ? 'Dihapus' : 'Lunas') : invoice.overdue ? 'Jatuh tempo' : invoice.status === 'partial' ? 'Sebagian' : 'Belum dibayar'
