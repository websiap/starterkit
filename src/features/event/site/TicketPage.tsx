/** @jsxImportSource react */
import { useEffect, useState, type CSSProperties } from 'react'
import { ChevronLeft, Printer } from 'lucide-react'
import { renderSVG } from 'uqr'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { mediaUrl, type PublicAttendee, type PublicOrder, type TicketSample, type TicketSource } from '../contract'
import { formatRange } from '../format'
import { api, orderApi, orderFromUrl, orderUrl } from './api'
import { Notice } from './CheckoutPage'
import { MovedNotice } from './ScheduleChange'

/** One ticket, or all of an order's (`semua`), each with the QR code that check-in scans. Prints one per page. */
export function TicketPage() {
  const { code, token, attendee } = orderFromUrl()
  const [order, setOrder] = useState<PublicOrder | null>(null)
  const [error, setError] = useState('')
  useEffect(() => { api<PublicOrder>(orderApi(code, token)).then(setOrder).catch((e: Error) => setError(e.message)) }, [code, token])

  if (error) return <Notice title="Tiket tidak ditemukan" text="Periksa tautannya, atau cari pesanan dengan kode dan kontak Anda." link="/cek-pesanan" />
  if (!order) return <Skeleton className="mx-auto h-96 w-full max-w-sm" />
  if (order.closed_by) return <Notice title="Tiket tidak berlaku lagi" text={order.closed_by === 'date' ? 'Penyelenggara membatalkan acara di tanggal ini.' : 'Anda memilih tidak bisa hadir di jadwal baru.'} link={orderUrl(code, token)} />
  if (order.status !== 'completed' && order.status !== 'awaiting_transfer') return <Notice title="Tiket belum tersedia" text="Tiket terbit setelah pesanan selesai." link={orderUrl(code, token)} />
  const shown = order.attendees.filter((a) => a.status === 'active' && (attendee === 'semua' || a.code === attendee))
  if (shown.length === 0) return <Notice title="Tiket tidak ditemukan" text="Tiket ini tidak ada atau sudah dibatalkan." link={orderUrl(code, token)} />

  return <div className="space-y-6">
    <div className="flex items-center justify-between gap-3 print:hidden">
      <a href={orderUrl(code, token)} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ChevronLeft className="size-4" />Pesanan {order.code}</a>
      <Button onClick={() => print()}><Printer />{shown.length > 1 ? 'Cetak semua' : 'Cetak'}</Button>
    </div>
    <MovedNotice order={order}><p className="text-sm">Tiket dan kode QR ini tetap berlaku di jadwal baru.</p></MovedNotice>
    <div className="space-y-6">{shown.map((a) => <TicketCard key={a.code} order={order} attendee={a} />)}</div>
  </div>
}

/** The ticket design editor's preview: a made-up ticket with the design being edited. */
export function TicketSamplePage({ sample }: { sample: TicketSample }) {
  return <div className="space-y-6">
    <div className="flex items-center justify-between gap-3 print:hidden">
      <p className="text-sm text-muted-foreground">Contoh tiket, tidak berlaku untuk masuk.</p>
      <Button onClick={() => print()}><Printer />Cetak</Button>
    </div>
    <TicketCard order={sample.source} attendee={sample.attendee} />
  </div>
}

/**
 * One ticket, in the event's ticket design. It follows its own width, not the screen's: the QR code sits beside the
 * details where there is room (large screens, A4 paper), above them on a phone.
 */
function TicketCard({ order, attendee }: { order: TicketSource; attendee: PublicAttendee }) {
  const svg = renderSVG(attendee.code, { border: 2, ecc: 'M' })
  const { event, date, ticket_look: look } = order
  return <div className="@container mx-auto max-w-sm break-inside-avoid not-last:break-after-page sm:max-w-3xl print:max-w-none" style={look.accent ? { '--primary': look.accent } as CSSProperties : undefined}>
    <article className="overflow-hidden rounded-2xl border bg-background shadow-sm [print-color-adjust:exact] print:bg-white print:shadow-none">
      <div className="flex items-start gap-4 border-t-4 border-primary bg-primary/10 p-5">
        {look.logo_key && <img src={mediaUrl(look.logo_key)} alt="" className="max-h-16 max-w-24 shrink-0 object-contain" />}
        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-xs font-medium text-muted-foreground">TIKET{order.status === 'awaiting_transfer' && <span className="ml-2 rounded bg-warning/20 px-1.5 py-0.5 text-warning">BELUM LUNAS</span>}</p>
          <h1 className="text-lg font-semibold leading-snug wrap-anywhere @xl:text-xl">{event.title}</h1>
          {look.date !== 'hidden' && <>
            <p className="text-sm">{formatRange(date.starts_at, look.date === 'range' ? date.ends_at : null, event.timezone)}</p>
            {date.label && <p className="text-sm text-muted-foreground">{date.label}</p>}
          </>}
        </div>
      </div>
      <div className="flex flex-col @xl:flex-row-reverse">
        <div className="space-y-3 p-5 @xl:w-64 @xl:shrink-0 @xl:border-l @xl:border-dashed">
          <div className="mx-auto w-56 max-w-full rounded-lg bg-white p-2 [&_svg]:h-auto [&_svg]:w-full" role="img" aria-label={`Kode QR tiket ${attendee.code}`} dangerouslySetInnerHTML={{ __html: svg }} />
          <p className="text-center font-mono text-sm tracking-widest">{attendee.code}</p>
          <p className="text-center text-xs text-muted-foreground">Tunjukkan kode QR ini di pintu masuk.</p>
        </div>
        <div className="min-w-0 flex-1 space-y-4 border-t p-5 @xl:border-t-0">
          <dl className="grid grid-cols-2 gap-4 text-sm wrap-anywhere">
            <div className="col-span-2"><dt className="text-muted-foreground">Nama</dt><dd className="text-base font-semibold">{attendee.name}</dd></div>
            <div><dt className="text-muted-foreground">Tiket</dt><dd className="font-medium">{attendee.ticket}</dd></div>
            <div><dt className="text-muted-foreground">Pesanan</dt><dd className="font-mono">{order.code}</dd></div>
            <div className="col-span-2"><dt className="text-muted-foreground">Lokasi</dt><dd>{event.location_type === 'online' ? 'Online' : [event.venue_name, event.venue_address].filter(Boolean).join(', ') || '-'}</dd></div>
          </dl>
          {look.note && <p className="whitespace-pre-line border-t pt-4 text-sm text-muted-foreground wrap-anywhere">{look.note}</p>}
        </div>
      </div>
    </article>
  </div>
}
