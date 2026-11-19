/** @jsxImportSource react */
import { Badge } from '@/ui/components/badge'
import type { InvoiceSummary } from '../contract'

/** The status of an invoice as the lists and the drawer show it: past due wins over unpaid and partly paid. */
export function InvoiceStatusBadge({ invoice }: { invoice: Pick<InvoiceSummary, 'status' | 'overdue'> }) {
  if (invoice.status === 'draft') return <Badge variant="outline">Draf</Badge>
  if (invoice.status === 'paid') return <Badge variant="secondary">Lunas</Badge>
  if (invoice.overdue) return <Badge variant="destructive">Jatuh tempo</Badge>
  return invoice.status === 'partial' ? <Badge>Sebagian</Badge> : <Badge variant="secondary">Belum dibayar</Badge>
}
