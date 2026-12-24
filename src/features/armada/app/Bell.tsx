/** @jsxImportSource react */
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useLocation } from 'react-router-dom'
import { Bell as BellIcon } from 'lucide-react'
import type { NotificationItem, NotificationKind } from '@/features/armada/contract'
import { Button } from '@/ui/components/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/ui/components/popover'
import { Skeleton } from '@/ui/components/skeleton'
import { queryClient } from '@/ui/shared'
import { cn } from '@/ui/utils'
import { AreaLink } from './AreaLink'
import { useOffice } from './office'

const LIST = '/api/armada/notifications', UNREAD = '/api/armada/notifications/unread'
const TEXT: Record<NotificationKind, (item: NotificationItem) => string> = {
  waiting: ({ booking }) => `${booking.booker} memesan ${booking.car}`,
  withdrawn: ({ booking }) => `${booking.booker} membatalkan pesanan ${booking.car}`,
  approved: ({ booking }) => `Pesanan ${booking.car} disetujui`,
  rejected: ({ booking }) => `Pesanan ${booking.car} ditolak`,
  reopened: ({ booking }) => `Pesanan ${booking.car} dibuka lagi dan menunggu persetujuan`,
  changed: ({ booking }) => `Pesanan ${booking.car} diubah admin`,
  finished: ({ booking }) => `Pesanan ${booking.car} diselesaikan admin`,
  cancelled: ({ booking }) => `Pesanan ${booking.car} dibatalkan admin`,
  booked: ({ actor, booking }) => `${actor} memesankan ${booking.car} untuk Anda`,
}

/** The bell in the top bar. Its number is asked for when a page opens or the window gets the focus, at most once a minute. */
export function Bell() {
  const { pathname } = useLocation()
  const [open, setOpen] = useState(false)
  const { data } = useQuery<{ unread: number }>({ queryKey: [UNREAD], staleTime: 60_000 })
  useEffect(() => { void queryClient.refetchQueries({ queryKey: [UNREAD], stale: true }) }, [pathname])
  const unread = data?.unread ?? 0
  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger asChild><Button variant="ghost" size="icon" className="relative" aria-label={unread ? `Notifikasi: ${unread} belum dibaca` : 'Notifikasi'}>
      <BellIcon />
      {unread > 0 && <span className="absolute -top-0.5 -right-0.5 min-w-4.5 rounded-full bg-primary px-1 text-center text-[11px] leading-4.5 font-semibold text-primary-foreground tabular-nums">{unread}</span>}
    </Button></PopoverTrigger>
    <PopoverContent align="end" className="w-[min(24rem,calc(100vw-1rem))] p-0">{open && <List onClose={() => setOpen(false)} />}</PopoverContent>
  </Popover>
}

function List({ onClose }: { onClose: () => void }) {
  const office = useOffice()
  const { data, error } = useQuery<{ items: NotificationItem[] }>({ queryKey: [LIST] })
  const items = data?.items ?? []
  // A failed mark leaves it unread, which the next look shows.
  // `keepalive`: from an /admin page the link loads another page at once, which would stop a plain request.
  const read = (which: { id: number } | { until: number }) => {
    fetch(LIST, { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(which) })
      .then(() => queryClient.invalidateQueries(), () => {})
  }
  return <div>
    <div className="flex min-h-12 items-center justify-between gap-2 border-b px-4 py-2">
      <h2 className="font-medium">Notifikasi</h2>
      {items.some((item) => item.unread) && <Button variant="ghost" size="sm" onClick={() => read({ until: items[0]!.id })}>Tandai semua dibaca</Button>}
    </div>
    {error ? <p role="alert" className="p-4 text-sm text-destructive">{error.message}</p>
      : !data ? <div className="space-y-3 p-4"><Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-full" /></div>
      : !items.length ? <p className="px-4 py-8 text-center text-sm text-muted-foreground">Belum ada notifikasi.</p>
      : <ul className="max-h-[min(28rem,70vh)] divide-y overflow-y-auto">{items.map((item) => <li key={item.id}>
        <AreaLink to={`/app/pesanan/${item.booking.id}`} onClick={() => { if (item.unread) read({ id: item.id }); onClose() }} className={cn('block space-y-0.5 px-4 py-3 text-sm hover:bg-accent', item.unread && 'bg-primary/5')}>
          <span className="flex items-start justify-between gap-2"><span className={cn('min-w-0 break-words', item.unread && 'font-medium')}>{TEXT[item.kind](item)}</span>
            {item.unread && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-primary"><span className="sr-only">Belum dibaca</span></span>}</span>
          {item.reason && <span className="block break-words">Alasan: {item.reason}</span>}
          <span className="block text-muted-foreground">{office.range(item.booking.starts_at, item.booking.ends_at)}</span>
          <span className="block text-xs text-muted-foreground">{office.moment(item.at)}</span>
        </AreaLink>
      </li>)}</ul>}
  </div>
}
