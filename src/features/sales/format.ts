// How the sales documents show quantities, percentages, and status in words. Pure.
import { formatNumber } from '@/ui/number'
import type { InvoiceSummary } from './contract'

/** Quantities are thousandths (`1500` is 1,5). */
export const formatQuantity = (quantity: number) => formatNumber(quantity, { decimals: 3, trimZeros: true })

/** Percentages are hundredths of a percent (`1100` is 11%). */
export const formatPercent = (rate: number) => `${formatNumber(rate, { decimals: 2, trimZeros: true })}%`

/** The status of an invoice in words: past due wins over unpaid and partly paid. */
export const invoiceStatusText = (invoice: Pick<InvoiceSummary, 'status' | 'overdue' | 'total' | 'written_off_total'>) =>
  invoice.status === 'draft' ? 'Draf' : invoice.status === 'paid' ? (invoice.total > 0 && invoice.written_off_total === invoice.total ? 'Dihapus' : 'Lunas') : invoice.overdue ? 'Jatuh tempo' : invoice.status === 'partial' ? 'Sebagian' : 'Belum dibayar'
