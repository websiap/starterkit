/** @jsxImportSource react */
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { CalendarPlus, Clock, Copy, Landmark, MapPin, Pencil, Printer, Share2, Ticket, Video } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Skeleton } from '@/ui/components/skeleton'
import { ORDER_STATUS_LABELS, type PublicOrder } from '../contract'
import { formatDay, formatRange, formatTime, rupiah } from '../format'
import { api, checkoutUrl, orderApi, orderFromUrl } from './api'
import { Notice, Summary } from './CheckoutPage'
import { useOrderUpdates } from './live'

/** Step 4 and the buyer's lasting page: tickets, the date, the place, and the link to keep (no email is sent). */
export function OrderPage() {
  const { code, token } = orderFromUrl()
  const [order, setOrder] = useState<PublicOrder | null>(null)
  const [error, setError] = useState('')
  const [renaming, setRenaming] = useState(false)
  const load = useCallback(() => { api<PublicOrder>(orderApi(code, token)).then(setOrder).catch((e: Error) => setError(e.message)) }, [code, token])
  useEffect(load, [load])
  useOrderUpdates(code, token, order?.status === 'awaiting_transfer' || order?.status === 'awaiting_payment', load)

  if (error) return <Notice title="Pesanan tidak ditemukan" text="Periksa tautannya, atau cari pesanan dengan kode dan kontak Anda." link="/cek-pesanan" />
  if (!order) return <div className="space-y-4"><Skeleton className="h-32 w-full" /><Skeleton className="h-48 w-full" /></div>
  if (order.status === 'reserved') return <Notice title="Pesanan belum selesai" text="Lengkapi data pemesan untuk menyelesaikan pesanan." link={checkoutUrl(code, token)} />
  if (order.status === 'awaiting_payment') return <Notice title="Pembayaran belum selesai" text="Selesaikan pembayaran sebelum waktunya habis. Halaman pembayaran berpindah sendiri setelah lunas." link={checkoutUrl(code, token)} />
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
      {(order.status === 'completed' || order.status === 'awaiting_transfer') && <div className="flex flex-wrap gap-2 pt-2">
        {order.attendees.length > 0 && <Button asChild><a href={ticketUrl('semua')}><Printer />Cetak semua tiket</a></Button>}
        <Button variant="outline" asChild><a href={orderApi(code, token, '/kalender')}><CalendarPlus />Tambahkan ke kalender</a></Button>
      </div>}
    </section>

    {order.status === 'awaiting_transfer' && <TransferBox order={order} code={code} token={token} onReported={load} />}
    {order.status === 'needs_refund' && <section className="space-y-1 rounded-xl border border-warning/40 bg-warning/10 p-5">
      <h2 className="font-semibold">Pembayaran diterima, tetapi tiket sudah habis</h2>
      <p className="text-sm">Pembayaran Anda masuk setelah waktu pemesanan habis, dan tiketnya sudah dipesan orang lain. Penyelenggara akan menghubungi Anda untuk pengembalian dana. Sebutkan kode pesanan {order.code}.</p>
    </section>}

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
        <div className="flex items-center justify-between gap-2"><h2 className="font-semibold">Tiket</h2>
          {order.names_editable && !renaming && <Button variant="ghost" size="sm" onClick={() => setRenaming(true)}><Pencil />Ubah nama peserta</Button>}</div>
        {renaming && <RenameAttendees order={order} code={code} token={token} onDone={() => { setRenaming(false); load() }} />}
        {order.status === 'needs_refund' ? <p className="text-sm text-muted-foreground">Tiket tidak diterbitkan untuk pesanan ini.</p> : order.attendees.length === 0 ? <p className="text-sm text-muted-foreground">Pesanan ini tidak berisi tiket peserta.</p>
          : !renaming && <ul className="divide-y rounded-xl border bg-background">{order.attendees.map((attendee) => <li key={attendee.code} className="flex items-center gap-3 px-4 py-3">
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

/** Transfer manual: where to send the money, by when, and "Saya sudah bayar". */
function TransferBox({ order, code, token, onReported }: { order: PublicOrder; code: string; token: string; onReported: () => void }) {
  const [busy, setBusy] = useState(false)
  async function report() {
    setBusy(true)
    try { await api(orderApi(code, token, '/sudah-bayar'), 'POST'); toast.success('Terima kasih. Penyelenggara akan memeriksa transfer Anda.'); onReported() }
    catch (failure) { toast.error((failure as Error).message) }
    finally { setBusy(false) }
  }
  return <section className="space-y-4 rounded-xl border border-warning/40 bg-warning/10 p-5">
    <div className="flex items-start gap-3"><Landmark className="mt-0.5 size-5 shrink-0" /><div>
      <h2 className="font-semibold">Selesaikan transfer</h2>
      <p className="text-sm">Transfer tepat <strong>{rupiah(order.total)}</strong> dan tulis kode <strong className="font-mono">{order.code}</strong> di berita transfer.</p>
    </div></div>
    {order.payment.transfer_instructions && <p className="whitespace-pre-line rounded-lg bg-background p-3 text-sm">{order.payment.transfer_instructions}</p>}
    {order.reserved_until && <p className="flex items-center gap-2 text-sm"><Clock className="size-4" />Tiket ditahan sampai {formatDay(order.reserved_until, order.event.timezone)}, {formatTime(order.reserved_until, order.event.timezone)}. Setelah itu pesanan batal otomatis.</p>}
    {order.payment.reported_at
      ? <p className="text-sm font-medium">Anda sudah melaporkan transfer. Penyelenggara akan mengonfirmasi; halaman ini berubah sendiri setelah lunas.</p>
      : <Button disabled={busy} onClick={() => void report()}>Saya sudah bayar</Button>}
  </section>
}

/** The buyer fixes attendee names (until the date starts); each ticket shows the new name. */
function RenameAttendees({ order, code, token, onDone }: { order: PublicOrder; code: string; token: string; onDone: () => void }) {
  const active = order.attendees.filter((a) => a.status === 'active')
  const [names, setNames] = useState(() => Object.fromEntries(active.map((a) => [a.code, a.name])))
  const [busy, setBusy] = useState(false)
  async function save(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    try { await api(orderApi(code, token, '/peserta'), 'PUT', { attendees: active.map((a) => ({ code: a.code, name: names[a.code] ?? '' })) }); toast.success('Nama peserta disimpan.'); onDone() }
    catch (failure) { toast.error((failure as Error).message) }
    finally { setBusy(false) }
  }
  return <form onSubmit={save} className="space-y-3 rounded-xl border bg-background p-4">
    {active.map((attendee, index) => <div key={attendee.code} className="space-y-1">
      <label htmlFor={`rename-${attendee.code}`} className="text-sm text-muted-foreground">Peserta {index + 1} · {attendee.ticket}</label>
      <Input id={`rename-${attendee.code}`} required maxLength={100} value={names[attendee.code] ?? ''} onChange={(e) => setNames({ ...names, [attendee.code]: e.target.value })} />
    </div>)}
    <div className="flex justify-end gap-2"><Button type="button" variant="outline" disabled={busy} onClick={onDone}>Batal</Button><Button type="submit" disabled={busy}>Simpan nama</Button></div>
  </form>
}
