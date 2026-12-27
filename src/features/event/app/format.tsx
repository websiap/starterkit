/** @jsxImportSource react */
// Formatting and small shared pieces for the organizer's pages. Times are shown in the event's time zone.
import { useOutletContext } from 'react-router-dom'
import { Badge } from '@/ui/components/badge'
import type { Workspace } from '@/ui/shared'
import { EVENT_STATUS_LABELS, type EventStatus, type EventSummary } from '../contract'

export { formatDay, formatMonth, formatRange, formatShortDay, formatTime, fromNow, toLocalInput } from '../format'

/** Draf, Aktif, Dibatalkan (a one-off event), Berakhir (live and its last date ended), Arsip. */
export function EventStatusBadge({ event }: { event: Pick<EventSummary, 'status' | 'last_ends_at' | 'cancelled'> }) {
  if (event.cancelled && event.status !== 'archived') return <Badge variant="destructive">Dibatalkan</Badge>
  const ended = event.status !== 'archived' && event.last_ends_at !== null && Date.parse(event.last_ends_at) < Date.now()
  if (ended) return <Badge variant="secondary">Berakhir</Badge>
  const variant: Record<EventStatus, 'success' | 'warning' | 'outline'> = { live: 'success', draft: 'warning', archived: 'outline' }
  return <Badge variant={variant[event.status]}>{EVENT_STATUS_LABELS[event.status]}</Badge>
}

/** Whether the signed-in account may change setup and money (Pengelola). Petugas only read. */
export function useCanManage() {
  return useOutletContext<Workspace>().user.role === 'admin'
}

export const errorMessage = (error: unknown, fallback = 'Gagal. Coba lagi.') => error instanceof Error ? error.message : fallback
