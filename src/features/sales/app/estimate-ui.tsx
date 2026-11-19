/** @jsxImportSource react */
import { Badge } from '@/ui/components/badge'
import type { EstimateSummary } from '../contract'

/** The status of an estimate as the lists and the drawer show it: an expired one that is still open says so. */
export function EstimateStatusBadge({ estimate }: { estimate: Pick<EstimateSummary, 'status' | 'expired'> }) {
  if (estimate.expired) return <Badge variant="destructive">Kedaluwarsa</Badge>
  switch (estimate.status) {
    case 'draft': return <Badge variant="outline">Draf</Badge>
    case 'sent': return <Badge variant="secondary">Terkirim</Badge>
    case 'accepted': return <Badge>Diterima</Badge>
    case 'rejected': return <Badge variant="outline" className="text-destructive">Ditolak</Badge>
    case 'converted': return <Badge variant="secondary">Dijadikan faktur</Badge>
  }
}

export const estimateStatusText = (estimate: Pick<EstimateSummary, 'status' | 'expired'>) =>
  estimate.expired ? 'Kedaluwarsa' : { draft: 'Draf', sent: 'Terkirim', accepted: 'Diterima', rejected: 'Ditolak', converted: 'Dijadikan faktur' }[estimate.status]
