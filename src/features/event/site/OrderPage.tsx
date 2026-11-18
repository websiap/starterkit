/** @jsxImportSource react */
import { useEffect, useState } from 'react'
import { CalendarPlus, Copy, MapPin, Printer, Share2, Ticket, Video } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Skeleton } from '@/ui/components/skeleton'
import { ORDER_STATUS_LABELS, type PublicOrder } from '../contract'
import { formatRange } from '../format'
import { api, checkoutUrl, orderApi, orderFromUrl } from './api'
import { Notice, Summary } from './CheckoutPage'

/** Step 4 and the buyer's lasting page: tickets, the date, the place, and the link to keep (no email is sent). */
export function OrderPage() {
  const { code, token } = orderFromUrl()
  const [order, setOrder] = useState<PublicOrder | null>(null)
  const [error, setError] = useState('')
  useEffect(() => { api<PublicOrder>(orderApi(code, token)).then(setOrder).catch((e: Error) => setError(e.message)) }, [code, token])

  if (error) return <Notice title="Pesanan tidak ditemukan" text="Periksa tautannya, atau cari pesanan dengan kode dan kontak Anda." link="/cek-pesanan" />
  if (!order) return <div className="space-y-4"><Skeleton className="h-32 w-full" /><Skeleton className="h-48 w-full" /></div>
  if (order.status === 'reserved') return <Notice title="Pesanan belum selesai" text="Lengkapi data pemesan untuk menyelesaikan pesanan." link={checkoutUrl(code, token)} />
  if (order.status === 'expired' || order.status === 'cancelled') return <Notice title={order.status === 'expired' ? 'Waktu pemesanan habis' : 'Pesanan dibatalkan'} text="Tiket pesanan ini sudah dilepas. Anda bisa memesan lagi dari halaman acara." event={order.event.slug} />

  const link = location.href
  const share = `Tiket saya untuk ${order.event.title}: ${link}`
  const ticketUrl = (attendee: string) => `/pesanan/${code}/tiket/${attendee}?t=${encodeURIComponent(token)}`
  async function copy() {
    try { await navigator.clipboard.writeText(link); toast.success('Tautan pesanan disalin.') } catch { toast.error('Tidak bisa menyalin. Salin dari kotak tautan.') }
  }

  return <div className="space-y-6">
    <section className="space-y-3 rounded-xl border bg-background p-6">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={order.status === 'completed' ? 'success' : 'warning'}>{ORDER_STATUS_LABELS[order.status]}</Badge>
        <span className="text-sm text-muted-foreground">Pesanan {order.code}</span>
      </div>
      <h1 className="text-2xl font-semibold tracking-tight">{order.status === 'completed' ? `Sampai jumpa di ${order.event.title}!` : order.event.title}</h1>
      <p className="text-muted-foreground">{formatRange(order.date.starts_at, order.date.ends_at, order.event.timezone)}{order.date.label ? ` · ${order.date.label}` : ''}</p>
      {order.event.location_type === 'online'
        ? <div className="flex items-start gap-2 text-sm"><Video className="mt-0.5 size-4 shrink-0" /><div>
          {order.event.online_url ? <a className="font-medium underline" href={order.event.online_url} target="_blank" rel="noreferrer">Gabung acara online</a> : 'Online'}
          {order.event.online_note && <p className="whitespace-pre-line text-muted-foreground">{order.event.online_note}</p>}
        </div></div>
        : <div className="flex items-start gap-2 text-sm"><MapPin className="mt-0.5 size-4 shrink-0" /><div>
          <p className="font-medium">{order.event.venue_name || 'Lokasi akan diumumkan'}</p>
          {order.event.venue_address && <p className="text-muted-foreground">{order.event.venue_address}</p>}
          {order.event.maps_url && <a className="underline" href={order.event.maps_url} target="_blank" rel="noreferrer">Buka peta</a>}
        </div></div>}
      {order.status === 'completed' && <div className="flex flex-wrap gap-2 pt-2">
        {order.attendees.length > 0 && <Button asChild><a href={ticketUrl('semua')}><Printer />Cetak semua tiket</a></Button>}
        <Button variant="outline" asChild><a href={orderApi(code, token, '/kalender')}><CalendarPlus />Tambahkan ke kalender</a></Button>
      </div>}
    </section>

    <section className="space-y-3 rounded-xl border border-primary/30 bg-primary/5 p-5">
      <div><h2 className="font-semibold">Simpan tautan ini</h2><p className="text-sm text-muted-foreground">Tiket hanya bisa dibuka lewat tautan ini. Simpan atau kirim ke WhatsApp Anda sendiri. Jika hilang, buka “Cek pesanan” dengan kode {order.code}.</p></div>
      <div className="flex flex-wrap gap-2">
        <Input readOnly value={link} aria-label="Tautan pesanan" className="min-w-0 flex-1 bg-background" onFocus={(e) => e.target.select()} />
        <Button variant="outline" onClick={() => void copy()}><Copy />Salin</Button>
        <Button variant="outline" asChild><a href={`https://wa.me/?text=${encodeURIComponent(share)}`} target="_blank" rel="noreferrer"><Share2 />WhatsApp</a></Button>
      </div>
    </section>

    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <section className="space-y-3">
        <h2 className="font-semibold">Tiket</h2>
        {order.attendees.length === 0 ? <p className="text-sm text-muted-foreground">Pesanan ini tidak berisi tiket peserta.</p>
          : <ul className="divide-y rounded-xl border bg-background">{order.attendees.map((attendee) => <li key={attendee.code} className="flex items-center gap-3 px-4 py-3">
            <Ticket className="size-5 shrink-0 text-muted-foreground" />
            <div className="min-w-0 flex-1"><p className="font-medium">{attendee.name}</p><p className="text-sm text-muted-foreground">{attendee.ticket}</p></div>
            {attendee.status === 'cancelled' ? <Badge variant="secondary">Dibatalkan</Badge> : <Button variant="outline" size="sm" asChild><a href={ticketUrl(attendee.code)}>Lihat tiket</a></Button>}
          </li>)}</ul>}
      </section>
      <aside className="space-y-3">
        <Summary order={order} />
        <div className="rounded-xl border bg-background p-4 text-sm"><p className="text-muted-foreground">Pemesan</p><p className="font-medium">{order.name}</p><p>{order.email}</p><p>{order.phone && `+${order.phone}`}</p></div>
      </aside>
    </div>
  </div>
}
