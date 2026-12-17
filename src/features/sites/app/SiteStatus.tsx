/** @jsxImportSource react */
import { Loader } from 'lucide-react'
import type { Site } from '@/features/sites/contract'
import { Badge } from '@/ui/components/badge'
import { STATUS } from './format'

/** A site's status; "Menyinkronkan" while a job of it is queued or running. */
export function SiteStatus({ site }: { site: Site }) {
  if (site.busy) return <Badge variant="secondary"><Loader className="animate-spin" />Menyinkronkan</Badge>
  const status = STATUS[site.status]
  return <Badge variant={status.variant}>{status.label}</Badge>
}
