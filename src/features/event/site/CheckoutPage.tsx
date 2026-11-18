/** @jsxImportSource react */
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Clock, Copy } from 'lucide-react'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import type { AttendeeInput, PublicOrder } from '../contract'
import { formatRange, rupiah } from '../format'
import { api, orderApi, orderFromUrl, orderUrl } from './api'
import { useOrderUpdates } from './live'
import { PaymentStep } from './PaymentStep'

/** Steps 2–3. A free order completes from step 2; a paid one goes on to choose how to pay. */
export function CheckoutPage() {
  const { code, token } = orderFromUrl()
  const [order, setOrder] = useState<PublicOrder | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(() => { api<PublicOrder>(orderApi(code, token)).then(setOrder).catch((e: Error) => setError(e.message)) }, [code, token])
  useEffect(load, [load])
  useOrderUpdates(code, token, order?.status === 'awaiting_payment', load)
  useEffect(() => { if (order && ['completed', 'awaiting_transfer', 'needs_refund'].includes(order.status)) location.replace(orderUrl(code, token)) }, [order, code, token])

  if (error) return <Notice title="Pesanan tidak ditemukan" text={error} />
  if (!order) return <div className="space-y-4"><Skeleton className="h-20 w-full" /><Skeleton className="h-64 w-full" /></div>
  if (order.status === 'expired') return <Notice title="Waktu pemesanan habis" text="Tiket yang Anda pilih sudah dilepas agar bisa dipesan orang lain. Silakan mulai lagi dari halaman acara." event={order.event.slug} />
  if (order.status === 'cancelled') return <Notice title="Pesanan dibatalkan" text="Anda bisa memulai pesanan baru kapan saja." event={order.event.slug} />
  if (order.status !== 'reserved' && order.status !== 'awaiting_payment') return <Notice title="Pesanan sedang diproses" text="Buka halaman pesanan untuk melihat statusnya." link={orderUrl(code, token)} />
  const expire = () => setOrder({ ...order, status: 'expired' })
  if (order.details_done) return <Pay order={order} code={code} token={token} onOrder={setOrder} onExpire={expire} />
  return <Details order={order} code={code} token={token} onOrder={setOrder} onExpire={expire} />
}

/** Step 3 with the header and the summary beside it. */
function Pay({ order, code, token, onOrder, onExpire }: { order: PublicOrder; code: string; token: string; onOrder: (order: PublicOrder) => void; onExpire: () => void }) {
  const [leaving, setLeaving] = useState(false)
  return <div className="space-y-6">
    <Header order={order} step={3} onExpire={onExpire} onLeave={() => setLeaving(true)} />
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <PaymentStep order={order} code={code} token={token} onOrder={onOrder} />
      <aside className="lg:sticky lg:top-6 lg:self-start"><Summary order={order} /></aside>
    </div>
    <LeaveDialog open={leaving} onOpenChange={setLeaving} code={code} token={token} slug={order.event.slug} />
  </div>
}

function LeaveDialog({ open, onOpenChange, code, token, slug }: { open: boolean; onOpenChange: (open: boolean) => void; code: string; token: string; slug: string }) {
  return <ConfirmDialog open={open} onOpenChange={onOpenChange} destructive title="Batalkan pesanan?" description="Tiket yang Anda pilih akan dilepas." confirmLabel="Ya, batalkan" cancelLabel="Tetap di sini"
    onConfirm={async () => { await api(orderApi(code, token, '/batal'), 'POST'); location.assign(`/acara/${slug}`) }} />
}

function Details({ order, code, token, onOrder, onExpire }: { order: PublicOrder; code: string; token: string; onOrder: (order: PublicOrder) => void; onExpire: () => void }) {
  const [buyer, setBuyer] = useState({ name: '', email: '', phone: '' })
  const [attendees, setAttendees] = useState<AttendeeInput[]>(order.slots.map(() => ({ name: '', email: '', phone: '' })))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [leaving, setLeaving] = useState(false)
  const free = order.total === 0

  const copyTo = (indexes: number[]) => setAttendees((list) => list.map((a, i) => indexes.includes(i) ? { name: buyer.name, email: buyer.email, phone: buyer.phone } : a))

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true); setError('')
    try {
      const next = await api<PublicOrder>(orderApi(code, token, '/data'), 'PUT', { ...buyer, attendees })
      if (next.status === 'completed') location.assign(orderUrl(code, token))
      else { onOrder(next); window.scrollTo({ top: 0 }) }
    } catch (failure) { setError((failure as Error).message); setBusy(false) }
  }

  return <div className="space-y-6">
    <Header order={order} step={2} onExpire={onExpire} onLeave={() => setLeaving(true)} />
    <form onSubmit={submit} className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="space-y-6">
        <Card title="Data pemesan" hint="Tautan pesanan dan tiket akan tampil setelah ini. Simpan baik-baik.">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Nama lengkap" id="buyer-name"><Input id="buyer-name" required maxLength={100} autoComplete="name" value={buyer.name} onChange={(e) => setBuyer({ ...buyer, name: e.target.value })} /></Field>
            <Field label="Email" id="buyer-email"><Input id="buyer-email" type="email" required maxLength={200} autoComplete="email" value={buyer.email} onChange={(e) => setBuyer({ ...buyer, email: e.target.value })} /></Field>
            <Field label="Nomor WhatsApp" id="buyer-phone"><Input id="buyer-phone" type="tel" required inputMode="tel" autoComplete="tel" placeholder="08xxxxxxxxxx" value={buyer.phone} onChange={(e) => setBuyer({ ...buyer, phone: e.target.value })} /></Field>
          </div>
        </Card>

        {attendees.length > 0 && <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">Data peserta</h2>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" disabled={!buyer.name} onClick={() => copyTo([0])}><Copy />Salin data saya ke peserta pertama</Button>
              {attendees.length > 1 && <Button type="button" variant="outline" size="sm" disabled={!buyer.name} onClick={() => copyTo(attendees.map((_, i) => i))}>Ke semua peserta</Button>}
            </div>
          </div>
          {attendees.map((attendee, index) => <Card key={index} title={`Peserta ${index + 1}`} hint={order.slots[index]!.ticket}>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Nama" id={`a${index}-name`}><Input id={`a${index}-name`} required maxLength={100} value={attendee.name} onChange={(e) => setAttendees((list) => list.map((a, i) => i === index ? { ...a, name: e.target.value } : a))} /></Field>
              <Field label="Email (opsional)" id={`a${index}-email`}><Input id={`a${index}-email`} type="email" maxLength={200} value={attendee.email} onChange={(e) => setAttendees((list) => list.map((a, i) => i === index ? { ...a, email: e.target.value } : a))} /></Field>
              <Field label="WhatsApp (opsional)" id={`a${index}-phone`}><Input id={`a${index}-phone`} type="tel" inputMode="tel" value={attendee.phone} onChange={(e) => setAttendees((list) => list.map((a, i) => i === index ? { ...a, phone: e.target.value } : a))} /></Field>
            </div>
          </Card>)}
        </div>}
      </div>

      <aside className="space-y-4 lg:sticky lg:top-6 lg:self-start">
        <Summary order={order} />
        {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
        <Button type="submit" size="lg" className="w-full" disabled={busy}>{busy ? 'Memproses…' : free ? 'Selesaikan pesanan' : 'Lanjut ke pembayaran'}</Button>
      </aside>
    </form>
    <LeaveDialog open={leaving} onOpenChange={setLeaving} code={code} token={token} slug={order.event.slug} />
  </div>
}

/** Event, date, "Langkah N dari 4", the countdown, and Batalkan. */
export function Header({ order, step, onExpire, onLeave }: { order: PublicOrder; step: number; onExpire: () => void; onLeave: () => void }) {
  const left = useCountdown(order.reserved_until, onExpire)
  return <div className="flex flex-wrap items-start justify-between gap-4 rounded-xl border bg-background p-4">
    <div className="space-y-1">
      <p className="text-xs font-medium text-muted-foreground">Langkah {step} dari 4</p>
      <h1 className="text-xl font-semibold">{order.event.title}</h1>
      <p className="text-sm text-muted-foreground">{formatRange(order.date.starts_at, order.date.ends_at, order.event.timezone)}{order.date.label ? ` · ${order.date.label}` : ''}</p>
    </div>
    <div className="flex items-center gap-2">
      {left !== null && <span className="inline-flex items-center gap-1.5 rounded-full bg-warning/15 px-3 py-1 text-sm font-medium text-warning tabular-nums" role="timer" aria-live="off"><Clock className="size-4" />Sisa waktu {left}</span>}
      <Button type="button" variant="ghost" onClick={onLeave}>Batalkan</Button>
    </div>
  </div>
}

function useCountdown(until: string | null, onExpire: () => void) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer) }, [])
  const ms = until ? Date.parse(until) - now : null
  useEffect(() => { if (ms !== null && ms <= 0) onExpire() }, [ms, onExpire])
  if (ms === null) return null
  const seconds = Math.max(0, Math.floor(ms / 1000))
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
}

export function Summary({ order }: { order: PublicOrder }) {
  return <div className="space-y-3 rounded-xl border bg-background p-4">
    <h2 className="font-semibold">Ringkasan pesanan</h2>
    <ul className="space-y-1.5 text-sm">{order.items.map((item) => <li key={item.id} className="flex justify-between gap-3">
      <span>{item.quantity} × {item.name}</span><span className="tabular-nums">{item.unit_price === 0 ? 'Gratis' : rupiah(item.unit_price * item.quantity)}</span>
    </li>)}</ul>
    <div className="flex justify-between border-t pt-3 font-semibold"><span>Total</span><span className="tabular-nums">{order.total === 0 ? 'Gratis' : rupiah(order.total)}</span></div>
    <p className="text-xs text-muted-foreground">Kode pesanan {order.code}</p>
  </div>
}

const Card = ({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) =>
  <section className="space-y-4 rounded-xl border bg-background p-5"><div><h2 className="font-semibold">{title}</h2>{hint && <p className="text-sm text-muted-foreground">{hint}</p>}</div>{children}</section>
const Field = ({ label, id, children }: { label: string; id: string; children: ReactNode }) => <div className="space-y-2"><Label htmlFor={id}>{label}</Label>{children}</div>

export function Notice({ title, text, event, link }: { title: string; text: string; event?: string; link?: string }) {
  return <div className="mx-auto max-w-md space-y-3 rounded-xl border bg-background p-8 text-center">
    <h1 className="text-xl font-semibold">{title}</h1>
    <p className="text-sm text-muted-foreground">{text}</p>
    {event && <Button asChild><a href={`/acara/${event}`}>Kembali ke halaman acara</a></Button>}
    {link && <Button asChild><a href={link}>Buka halaman pesanan</a></Button>}
  </div>
}
