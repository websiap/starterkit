/** @jsxImportSource react */
import { Badge } from '@/ui/components/badge'
import { formatNumber } from '@/ui/number'
import type { InvoiceSummary } from '../contract'

/** The status of an invoice as the lists and the drawer show it: past due wins over unpaid and partly paid. */
export function InvoiceStatusBadge({ invoice }: { invoice: Pick<InvoiceSummary, 'status' | 'overdue'> }) {
  if (invoice.status === 'draft') return <Badge variant="outline">Draf</Badge>
  if (invoice.status === 'paid') return <Badge variant="secondary">Lunas</Badge>
  if (invoice.overdue) return <Badge variant="destructive">Jatuh tempo</Badge>
  return invoice.status === 'partial' ? <Badge>Sebagian</Badge> : <Badge variant="secondary">Belum dibayar</Badge>
}

/** The status in words, for copied text. */
export const invoiceStatusText = (invoice: Pick<InvoiceSummary, 'status' | 'overdue'>) =>
  invoice.status === 'draft' ? 'Draf' : invoice.status === 'paid' ? 'Lunas' : invoice.overdue ? 'Jatuh tempo' : invoice.status === 'partial' ? 'Sebagian' : 'Belum dibayar'

/** Quantities are thousandths (`1500` is 1,5). */
export const formatQuantity = (quantity: number) => formatNumber(quantity, { decimals: 3, trimZeros: true })

/** Percentages are hundredths of a percent (`1100` is 11%). */
export const formatPercent = (rate: number) => `${formatNumber(rate, { decimals: 2, trimZeros: true })}%`
