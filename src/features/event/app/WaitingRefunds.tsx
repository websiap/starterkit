/** @jsxImportSource react */
// Paid orders that wait for a refund: a line on the event dashboard, and one per event on the organizer dashboard. Only for
// who may record a refund; nothing when none wait.
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Undo2 } from 'lucide-react'
import { Button } from '@/ui/components/button'
import type { WaitingRefunds } from '../contract'
import { useCanManage } from './format'
import { rupiah } from './money'

const useWaitingRefunds = () => useQuery<WaitingRefunds[]>({ queryKey: ['/api/admin/refund'], enabled: useCanManage() }).data ?? []
const ordersPath = (eventId: number) => `/app/acara/${eventId}/pesanan?status=needs_refund`

export function EventRefunds({ eventId }: { eventId: number }) {
  const waiting = useWaitingRefunds().find((event) => event.event_id === eventId)
  if (!waiting) return null
  return <section className="flex flex-wrap items-center gap-3 rounded-xl border border-warning/40 bg-warning/10 px-5 py-4" aria-labelledby="refunds-title">
    <Undo2 className="size-5 shrink-0" aria-hidden />
    <div className="min-w-0 flex-1 basis-56"><h2 id="refunds-title" className="font-semibold">Perlu refund: {waiting.orders} pesanan</h2>
      <p className="text-sm">{rupiah(waiting.total)} belum Anda kembalikan. Setelah uangnya dikirim, catat refund di pesanannya.</p></div>
    <Button size="sm" variant="outline" asChild><Link to={ordersPath(eventId)}>Lihat pesanan</Link></Button>
  </section>
}

export function AllRefunds() {
  const events = useWaitingRefunds()
  if (events.length === 0) return null
  const sum = (key: 'orders' | 'total') => events.reduce((total, event) => total + event[key], 0)
  return <section className="rounded-xl border border-warning/40 bg-warning/10" aria-labelledby="refunds-title">
    <header className="flex items-start gap-3 px-5 py-3"><Undo2 className="mt-0.5 size-5 shrink-0" aria-hidden />
      <div><h2 id="refunds-title" className="font-semibold">Perlu refund: {sum('orders')} pesanan</h2>
        <p className="text-sm">{rupiah(sum('total'))} belum Anda kembalikan ke pembeli.</p></div></header>
    <ul className="max-h-60 divide-y divide-warning/30 overflow-y-auto border-t border-warning/30">{events.map((event) => <li key={event.event_id}>
      <Link to={ordersPath(event.event_id)} className="flex items-center justify-between gap-3 px-5 py-3 text-sm hover:bg-warning/10">
        <span className="min-w-0 truncate font-medium">{event.title}</span><span className="shrink-0 tabular-nums">{event.orders} pesanan · {rupiah(event.total)}</span>
      </Link></li>)}</ul>
  </section>
}
