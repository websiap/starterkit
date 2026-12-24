/** @jsxImportSource react */
import type { ComponentProps } from 'react'
import type { Booking } from '@/features/armada/contract'
import { shownLabel, type Shown } from '@/features/armada/status'
import { Badge } from '@/ui/components/badge'

const LOOK: Record<Shown, ComponentProps<typeof Badge>['variant']> = {
  pending: 'warning', approved: 'success', finished: 'secondary', rejected: 'destructive', cancelled: 'outline', expired: 'outline',
}

export function BookingStatus({ booking }: { booking: Pick<Booking, 'shown' | 'mark'> }) {
  return <span className="flex flex-wrap items-center gap-1.5">
    <Badge variant={LOOK[booking.shown]}>{shownLabel(booking.shown)}</Badge>
    {booking.mark && <Badge variant="outline">{booking.mark === 'running' ? 'Sedang berjalan' : 'Lewat waktu mulai'}</Badge>}
  </span>
}
