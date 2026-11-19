/** @jsxImportSource react */
import { Badge } from '@/ui/components/badge'
import type { BillSummary } from '../contract'

/** The status of a bill as the lists and the drawer show it: past due wins over unpaid and partly paid. */
export function BillStatusBadge({ bill }: { bill: Pick<BillSummary, 'status' | 'overdue'> }) {
  if (bill.status === 'draft') return <Badge variant="outline">Draf</Badge>
  if (bill.status === 'paid') return <Badge variant="secondary">Lunas</Badge>
  if (bill.overdue) return <Badge variant="destructive">Jatuh tempo</Badge>
  return bill.status === 'partial' ? <Badge>Sebagian</Badge> : <Badge variant="secondary">Belum dibayar</Badge>
}
