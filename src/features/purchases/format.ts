// How the purchase documents show status in words. Pure.
import type { BillSummary } from './contract'

export { formatPercent, formatQuantity } from '@/features/ledger/document-format'

/** The status of a bill in words: past due wins over unpaid and partly paid. */
export const billStatusText = (bill: Pick<BillSummary, 'status' | 'overdue'>) =>
  bill.status === 'draft' ? 'Draf' : bill.status === 'paid' ? 'Lunas' : bill.overdue ? 'Jatuh tempo' : bill.status === 'partial' ? 'Sebagian' : 'Belum dibayar'
