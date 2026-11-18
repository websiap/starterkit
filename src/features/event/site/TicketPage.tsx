/** @jsxImportSource react */
import { useEffect, useState } from 'react'
import { ChevronLeft, Printer } from 'lucide-react'
import { renderSVG } from 'uqr'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import type { PublicAttendee, PublicOrder } from '../contract'
import { formatRange } from '../format'
import { api, orderApi, orderFromUrl, orderUrl } from './api'
import { Notice } from './CheckoutPage'

/** One ticket, or all of an order's (`semua`), each with the QR code that check-in scans. Prints one per page. */
export function TicketPage() {
  const { code, token, attendee } = orderFromUrl()
  const [order, setOrder] = useState<PublicOrder | null>(null)
  const [error, setError] = useState('')
  useEffect(() => { api<PublicOrder>(orderApi(code, token)).then(setOrder).catch((e: Error) => setError(e.message)) }, [code, token])

  if (error) return <Notice title="Tiket tidak ditemukan" text="Periksa tautannya, atau cari pesanan dengan kode dan kontak Anda." link="/cek-pesanan" />
  if (!order) return <Skeleton className="mx-auto h-96 w-full max-w-sm" />
  if (order.status !== 'completed' && order.status !== 'awaiting_transfer') return <Notice title="Tiket belum tersedia" text="Tiket terbit setelah pesanan selesai." link={orderUrl(code, token)} />
  const shown = order.attendees.filter((a) => a.status === 'active' && (attendee === 'semua' || a.code === attendee))
  if (shown.length === 0) return <Notice title="Tiket tidak ditemukan" text="Tiket ini tidak ada atau sudah dibatalkan." link={orderUrl(code, token)} />

  return <div className="space-y-6">
    <div className="flex items-center justify-between gap-3 print:hidden">
      <a href={orderUrl(code, token)} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ChevronLeft className="size-4" />Pesanan {order.code}</a>
      <Button onClick={() => print()}><Printer />{shown.length > 1 ? 'Cetak semua' : 'Cetak'}</Button>
    </div>
    <div className="space-y-6">{shown.map((a) => <TicketCard key={a.code} order={order} attendee={a} />)}</div>
  </div>
}

function TicketCard({ order, attendee }: { order: PublicOrder; attendee: PublicAttendee }) {
  const svg = renderSVG(attendee.code, { border: 2, ecc: 'M' })
  return <article className="mx-auto max-w-sm overflow-hidden rounded-2xl border bg-background shadow-sm break-after-page print:shadow-none">
    <div className="space-y-1 bg-primary/10 p-5">
      <p className="text-xs font-medium text-muted-foreground">TIKET{order.status === 'awaiting_transfer' && <span className="ml-2 rounded bg-warning/20 px-1.5 py-0.5 text-warning">BELUM LUNAS</span>}</p>
      <h1 className="text-lg font-semibold leading-snug">{order.event.title}</h1>
      <p className="text-sm">{formatRange(order.date.starts_at, order.date.ends_at, order.event.timezone)}</p>
      {order.date.label && <p className="text-sm text-muted-foreground">{order.date.label}</p>}
    </div>
    <div className="space-y-4 p-5">
      <div className="mx-auto w-56 rounded-lg bg-white p-2 [&_svg]:h-auto [&_svg]:w-full" role="img" aria-label={`Kode QR tiket ${attendee.code}`} dangerouslySetInnerHTML={{ __html: svg }} />
      <p className="text-center font-mono text-sm tracking-widest">{attendee.code}</p>
      <dl className="grid grid-cols-2 gap-3 border-t pt-4 text-sm">
        <div><dt className="text-muted-foreground">Nama</dt><dd className="font-medium">{attendee.name}</dd></div>
        <div><dt className="text-muted-foreground">Tiket</dt><dd className="font-medium">{attendee.ticket}</dd></div>
        <div className="col-span-2"><dt className="text-muted-foreground">Lokasi</dt><dd>{order.event.location_type === 'online' ? 'Online' : [order.event.venue_name, order.event.venue_address].filter(Boolean).join(', ') || '-'}</dd></div>
        <div><dt className="text-muted-foreground">Pesanan</dt><dd className="font-mono">{order.code}</dd></div>
      </dl>
      <p className="text-center text-xs text-muted-foreground">Tunjukkan kode QR ini di pintu masuk.</p>
    </div>
  </article>
}
