/** @jsxImportSource react */
import { AnswersSection } from '../AnswersSection'
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Ban, CheckCircle2, Copy, Mail, Pencil, ReceiptText, Share2 } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/ui/components/sheet'
import { Skeleton } from '@/ui/components/skeleton'
import { Textarea } from '@/ui/components/textarea'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { request } from '@/ui/shared'
import { mailForStatus, NOTES_MAX, ORDER_MAIL_LABELS, PAID_BY_LABELS, type EventDetail, type OrderDetail, type OrderMail, type RefundTarget } from '../../contract'
import { attempt } from '../EventWorkspace'
import { errorMessage, formatDay, formatRange, formatTime, useCanManage } from '../format'
import { MoneyInput, rupiah } from '../money'
import { actorLabel, AttendeeStatusBadge, LOG_LABELS, OrderStatusBadge } from './status'

/** The buyer's private order link (what the buyer received at checkout). */
export const orderLink = (order: Pick<OrderDetail, 'code' | 'token'>) => `${location.origin}/pesanan/${order.code}?t=${encodeURIComponent(order.token)}`

export async function copyText(text: string, success: string) {
  try { await navigator.clipboard.writeText(text); toast.success(success) } catch { toast.error('Tidak bisa menyalin. Salin manual: ' + text) }
}

/** Opens the order on WhatsApp with its link, to the buyer's number when known. */
export function whatsappLink(order: Pick<OrderDetail, 'code' | 'token' | 'name' | 'phone' | 'status'>, title: string) {
  if (order.status === 'needs_refund') return whatsappMessage(order.phone, `Halo ${order.name}, uang pesanan ${order.code} untuk ${title} akan dikembalikan. Isi rekening tujuannya di halaman pesanan: ${orderLink(order)}`)
  return whatsappMessage(order.phone, `Halo ${order.name}, berikut tautan pesanan ${order.code} untuk ${title}. Tiket bisa dibuka di sini: ${orderLink(order)}`)
}

/** Without a number, WhatsApp asks whom to send it to. */
export const whatsappMessage = (phone: string, text: string) => `https://wa.me/${phone}?text=${encodeURIComponent(text)}`

type Dialogs = 'cancel' | 'refund' | 'buyer' | 'paid' | null

/** The order sheet (SPEC: "Pesanan"): summary, items, attendees, payments, notes, timeline, and the organizer's actions. */
export function OrderSheet({ event, orderId, onOpenChange, onOpenAttendee }: { event: EventDetail; orderId: number | null; onOpenChange: (open: boolean) => void; onOpenAttendee?: (id: number) => void }) {
  const { data: order, error } = useQuery<OrderDetail>({ queryKey: [`/api/acara/${event.id}/pesanan/${orderId}`], enabled: orderId !== null,
    // An email on its way: look again until it is sent or failed for now.
    refetchInterval: ({ state }) => state.data?.mails.some((m) => m.status === 'sending' || (m.status === 'pending' && m.attempts === 0 && !m.error)) ? 3000 : false })
  const canManage = useCanManage()
  const [dialog, setDialog] = useState<Dialogs>(null)
  const tz = event.timezone
  const base = `/api/admin/acara/${event.id}/pesanan/${orderId}`
  const ready = order && order.id === orderId ? order : null

  // Ended with its date while the money may have been on its way: marking it paid makes it "Perlu refund".
  const paidTooLate = ready !== null && ready.status === 'cancelled' && ready.closed_by !== null && !ready.paid_at
  const canMarkPaid = ready && ready.payment_method === 'transfer' && (ready.status === 'awaiting_transfer' || ready.status === 'expired' || paidTooLate)
  const canCancel = ready && ready.status !== 'cancelled' && ready.status !== 'expired'

  return <Sheet open={orderId !== null} onOpenChange={onOpenChange}>
    <SheetContent className="w-full gap-0 p-0 sm:max-w-2xl">
      <SheetHeader className="border-b">
        <SheetTitle className="font-mono">{ready?.code ?? 'Pesanan'}</SheetTitle>
        <SheetDescription>{ready ? `Dipesan ${formatDay(ready.created_at, tz)}, ${formatTime(ready.created_at, tz)} · ${ready.source === 'manual' ? 'dibuat manual' : 'online'}` : 'Memuat pesanan…'}</SheetDescription>
      </SheetHeader>
      <div className="min-h-0 flex-1 space-y-6 overflow-y-auto p-4">
        {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
        {!ready && !error && <div className="space-y-3"><Skeleton className="h-8 w-48" /><Skeleton className="h-32 w-full" /><Skeleton className="h-32 w-full" /></div>}
        {ready && <>
          <div className="space-y-3">
            <OrderStatusBadge order={ready} timezone={tz} />
            <div className="flex flex-wrap gap-2">
              {canManage && canMarkPaid && <Button size="sm" onClick={() => setDialog('paid')}><CheckCircle2 />Tandai lunas</Button>}
              <Button size="sm" variant="outline" onClick={() => void copyText(orderLink(ready), 'Tautan pesanan disalin.')}><Copy />Salin link pesanan</Button>
              <Button size="sm" variant="outline" asChild><a href={whatsappLink(ready, event.title)} target="_blank" rel="noreferrer"><Share2 />Kirim via WhatsApp</a></Button>
              {canManage && <Button size="sm" variant="outline" onClick={() => setDialog('buyer')}><Pencil />Ubah data pemesan</Button>}
              {canManage && ready.refundable > 0 && <Button size="sm" variant="outline" onClick={() => setDialog('refund')}><ReceiptText />Catat refund</Button>}
              {canManage && canCancel && <Button size="sm" variant="outline" className="text-destructive" onClick={() => setDialog('cancel')}><Ban />Batalkan</Button>}
            </div>
            {ready.status === 'needs_refund' && <Alert role="status"><AlertDescription>{ready.closed_by === 'buyer' ? 'Pembeli tidak bisa hadir di jadwal baru.' : ready.closed_by === 'date' ? 'Tanggal acara ini dibatalkan.' : 'Pembeli sudah membayar, tetapi tiketnya tidak bisa diterbitkan.'} Kembalikan dananya di luar aplikasi, lalu catat refund.</AlertDescription></Alert>}
            {canManage && ready.status === 'needs_refund' && ready.refundable > 0 && <Destination base={base} amount={ready.refundable} />}
          </div>

          <Section title="Ringkasan">
            <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
              <Row label="Jadwal">{formatRange(ready.date.starts_at, ready.date.ends_at, tz)}{ready.date.label ? ` · ${ready.date.label}` : ''}</Row>
              <Row label="Pemesan"><span className="font-medium">{ready.name || '—'}</span>{ready.email && <><br />{ready.email}</>}{ready.phone && <><br />+{ready.phone}</>}</Row>
              <Row label="Pembayaran">{ready.payment_method ? PAID_BY_LABELS[ready.payment_method] : 'Belum dipilih'}{ready.payment_ref ? ` · ${ready.payment_ref}` : ''}</Row>
              <Row label="Lunas">{ready.paid_at ? `${formatDay(ready.paid_at, tz)}, ${formatTime(ready.paid_at, tz)}` : ready.payment_method === 'free' ? 'Gratis' : 'Belum'}</Row>
              {ready.reserved_until && <Row label="Ditahan sampai">{formatDay(ready.reserved_until, tz)}, {formatTime(ready.reserved_until, tz)}</Row>}
            </dl>
          </Section>

          <Section title="Item">
            <ul className="divide-y rounded-lg border text-sm">
              {ready.items.map((item) => <li key={item.id} className="flex justify-between gap-3 px-3 py-2">
                <span>{item.quantity}× {item.name}{item.cancelled > 0 && <span className="text-muted-foreground"> ({item.cancelled} dibatalkan)</span>}</span>
                <span className="tabular-nums">{rupiah(item.unit_price * item.quantity)}</span>
              </li>)}
            </ul>
            <dl className="ml-auto max-w-xs space-y-1 text-sm">
              <Amount label="Subtotal" value={ready.subtotal} />
              {ready.discount > 0 && <Amount label={ready.promo_code ? `Diskon (${ready.promo_code})` : 'Diskon'} value={-ready.discount} />}
              {ready.charges.map((charge) => <Amount key={`${charge.kind}:${charge.name}`} label={charge.name} value={charge.amount} />)}
              <Amount label="Total" value={ready.total} strong />
              {ready.refunded > 0 && <Amount label="Direfund" value={-ready.refunded} />}
            </dl>
          </Section>

          <Section title={`Peserta (${ready.attendees.length})`}>
            {ready.attendees.length === 0 ? <p className="text-sm text-muted-foreground">Belum ada data peserta{ready.status === 'reserved' ? ': pembeli masih di langkah checkout.' : '.'}</p>
              : <ul className="divide-y rounded-lg border">{ready.attendees.map((attendee) => <li key={attendee.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                <div className="min-w-0 flex-1">
                  {onOpenAttendee ? <button type="button" className="font-medium hover:underline" onClick={() => onOpenAttendee(attendee.id)}>{attendee.name}</button> : <p className="font-medium">{attendee.name}</p>}
                  <p className="text-muted-foreground">{attendee.ticket} · <span className="font-mono">{attendee.code}</span></p>
                  {(ready.attendee_answers[attendee.id] ?? []).length > 0 && <p className="text-muted-foreground">{ready.attendee_answers[attendee.id]!.map((a) => `${a.title}: ${a.value}`).join(' · ')}</p>}
                </div>
                <AttendeeStatusBadge status={attendee.status} />
              </li>)}</ul>}
          </Section>

          {(ready.answers.length > 0 || ready.status !== 'reserved') && <AnswersSection eventId={event.id} answers={ready.answers}
            scope={{ kind: 'order', orderId: ready.id, ticketIds: [...new Set(ready.items.map((item) => item.ticket_type_id))] }} />}

          {ready.payments.length > 0 && <Section title="Transaksi Duitku">
            <ul className="divide-y rounded-lg border text-sm">{ready.payments.map((payment) => <li key={payment.merchant_order_id} className="flex flex-wrap justify-between gap-2 px-3 py-2">
              <span className="font-mono">{payment.merchant_order_id}</span>
              <span className="text-muted-foreground">{payment.method.toUpperCase()} · {rupiah(payment.amount)} · {PAYMENT_STATUS[payment.status] ?? payment.status}</span>
            </li>)}</ul>
          </Section>}

          {(event.mail_ready || ready.mails.length > 0) && <Mails order={ready} base={base} timezone={tz} canSend={canManage && event.mail_ready} />}

          <Notes key={ready.id} eventId={event.id} order={ready} canManage={canManage} />

          <Section title="Riwayat">
            <ol className="space-y-3 border-l pl-4 text-sm">{[...ready.log].reverse().map((entry) => <li key={entry.id} className="relative">
              <span className="absolute top-1.5 -left-[1.3rem] size-2 rounded-full bg-muted-foreground/60" />
              <p><span className="font-medium">{LOG_LABELS[entry.action] ?? entry.action}</span>{entry.detail && <span className="text-muted-foreground"> · {entry.detail}</span>}</p>
              <p className="text-xs text-muted-foreground">{formatDay(entry.created_at, tz)}, {formatTime(entry.created_at, tz)}{entry.actor && ` · ${actorLabel(entry.actor)}`}</p>
            </li>)}</ol>
          </Section>
        </>}
      </div>
      {/* Inside the sheet's content, so interacting with a dialog does not count as leaving the sheet. */}
      {ready && <>
        <CancelDialog open={dialog === 'cancel'} onOpenChange={(o) => setDialog(o ? 'cancel' : null)} order={ready} base={base} mails={event.mail_ready && !!ready.email} />
        {dialog === 'refund' && <RefundDialog order={ready} base={base} mails={event.mail_ready && !!ready.email} onClose={() => setDialog(null)} />}
        {dialog === 'buyer' && <BuyerDialog order={ready} base={base} onClose={() => setDialog(null)} />}
        <ConfirmDialog open={dialog === 'paid'} onOpenChange={(o) => setDialog(o ? 'paid' : null)} confirmLabel="Tandai lunas" title={`Tandai ${ready.code} lunas?`}
          description={`Pastikan ${rupiah(ready.total)} untuk ${ready.code} sudah diterima. ${paidTooLate ? 'Pesanan ini sudah dibatalkan, jadi statusnya menjadi “Perlu refund”.' : 'Tiket pembeli menjadi lunas.'}${event.mail_ready && ready.email ? ' Pemesan diberi tahu lewat email.' : ''}`}
          onConfirm={async () => { await request(`${base}/lunas`, 'POST'); toast.success('Pesanan ditandai lunas.') }} />
      </>}
    </SheetContent>

  </Sheet>
}

/** Where the buyer wants the refund. From its own admin route: never part of the order Petugas read. */
function Destination({ base, amount }: { base: string; amount: number }) {
  const { data } = useQuery<{ target: RefundTarget | null }>({ queryKey: [`${base}/tujuan-refund`] })
  if (!data) return null
  return <Section title="Tujuan refund">
    {data.target ? <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 text-sm">
      <div><p className="font-medium">{data.target.bank} · <span className="font-mono">{data.target.number}</span></p><p className="text-muted-foreground">a.n. {data.target.holder} · {rupiah(amount)}</p></div>
      <Button size="sm" variant="outline" onClick={() => void copyText(data.target!.number, 'Nomor disalin.')}><Copy />Salin nomor</Button>
    </div> : <p className="text-sm text-muted-foreground">Pembeli belum mengisi rekening tujuan. Kirim link pesanan, lalu minta pembeli mengisinya di sana.</p>}
  </Section>
}

const PAYMENT_STATUS: Record<string, string> = { pending: 'menunggu', paid: 'dibayar', failed: 'gagal', expired: 'kedaluwarsa' }

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="space-y-2"><h3 className="text-sm font-semibold">{title}</h3>{children}</section>
}
function Row({ label, children }: { label: string; children: ReactNode }) {
  return <div><dt className="text-muted-foreground">{label}</dt><dd>{children}</dd></div>
}
function Amount({ label, value, strong = false }: { label: string; value: number; strong?: boolean }) {
  return <div className={strong ? 'flex justify-between border-t pt-1 font-semibold' : 'flex justify-between'}><dt>{label}</dt><dd className="tabular-nums">{value < 0 ? `−${rupiah(-value)}` : rupiah(value)}</dd></div>
}

const MAIL_STATUS = (mail: OrderMail) => mail.status === 'sent' ? 'Terkirim' : mail.status === 'failed' ? 'Gagal' : mail.attempts > 0 || mail.error ? 'Akan dicoba lagi' : 'Dalam antrean'

/** The emails the buyer got about this order, and Kirim ulang for the one that fits its status. */
function Mails({ order, base, timezone, canSend }: { order: OrderDetail; base: string; timezone: EventDetail['timezone']; canSend: boolean }) {
  const [busy, setBusy] = useState(false)
  const kind = mailForStatus(order.status, order.closed_by)
  async function send() {
    setBusy(true)
    await attempt(() => request(`${base}/email`, 'POST'), `Email “${ORDER_MAIL_LABELS[kind!]}” dikirim ke ${order.email}.`)
    setBusy(false)
  }
  return <Section title="Email ke pemesan">
    {order.mails.length === 0 ? <p className="text-sm text-muted-foreground">{order.email ? 'Belum ada email dalam 30 hari terakhir.' : 'Pemesan tidak mengisi email.'}</p>
      : <ul className="divide-y rounded-lg border text-sm">{order.mails.map((mail) => { const at = mail.sent_at ?? mail.created_at; return <li key={mail.kind} className="space-y-0.5 px-3 py-2">
        <div className="flex flex-wrap justify-between gap-2"><span>{ORDER_MAIL_LABELS[mail.kind]}</span>
          <span className={mail.status === 'failed' ? 'text-destructive' : 'text-muted-foreground'}>{MAIL_STATUS(mail)} · {formatDay(at, timezone)}, {formatTime(at, timezone)}</span></div>
        {mail.error && mail.status !== 'sent' && <p className="text-xs text-muted-foreground wrap-anywhere">{mail.error}</p>}
      </li> })}</ul>}
    {canSend && kind && order.email && <Button size="sm" variant="outline" disabled={busy} onClick={() => void send()}><Mail />{order.mails.some((m) => m.kind === kind) ? 'Kirim ulang email' : 'Kirim email'}</Button>}
  </Section>
}

/** Internal notes: never shown to the buyer. */
function Notes({ eventId, order, canManage }: { eventId: number; order: OrderDetail; canManage: boolean }) {
  const [notes, setNotes] = useState(order.notes)
  const [busy, setBusy] = useState(false)
  useEffect(() => setNotes(order.notes), [order.notes])
  if (!canManage) return order.notes ? <Section title="Catatan internal"><p className="whitespace-pre-line text-sm">{order.notes}</p></Section> : null
  async function save() {
    setBusy(true)
    await attempt(() => request(`/api/admin/acara/${eventId}/pesanan/${order.id}`, 'PATCH', { notes }), 'Catatan disimpan.')
    setBusy(false)
  }
  return <Section title="Catatan internal">
    <Textarea rows={3} maxLength={NOTES_MAX} value={notes} placeholder="Hanya terlihat oleh tim Anda, tidak oleh pembeli." aria-label="Catatan internal" onChange={(e) => setNotes(e.target.value)} />
    {notes !== order.notes && <div className="flex justify-end gap-2"><Button size="sm" variant="ghost" disabled={busy} onClick={() => setNotes(order.notes)}>Batal</Button><Button size="sm" disabled={busy} onClick={() => void save()}>Simpan catatan</Button></div>}
  </Section>
}

function CancelDialog({ open, onOpenChange, order, base, mails }: { mails: boolean; open: boolean; onOpenChange: (open: boolean) => void; order: OrderDetail; base: string }) {
  const [refund, setRefund] = useState(true)
  return <ConfirmDialog open={open} onOpenChange={onOpenChange} destructive confirmLabel="Batalkan pesanan" cancelLabel="Kembali" title={`Batalkan ${order.code}?`}
    description={`Tiket pesanan ini dilepas dan bisa dipesan orang lain. Semua peserta di dalamnya ikut dibatalkan.${mails ? ' Pemesan diberi tahu lewat email.' : ''}`}
    onConfirm={async () => { await request(`${base}/batal`, 'POST', { refund: order.refundable > 0 && refund }); toast.success('Pesanan dibatalkan.') }}>
    {order.refundable > 0 && <label className="flex items-start gap-2 text-sm"><Checkbox checked={refund} onCheckedChange={(v) => setRefund(v === true)} className="mt-0.5" />
      <span>Juga catat refund {rupiah(order.refundable)}<br /><span className="text-muted-foreground">Kembalikan dananya sendiri di luar aplikasi; ini hanya mencatat.</span></span></label>}
  </ConfirmDialog>
}

function RefundDialog({ order, base, mails, onClose }: { mails: boolean; order: OrderDetail; base: string; onClose: () => void }) {
  const [full, setFull] = useState(true)
  const [amount, setAmount] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const value = full ? order.refundable : amount ?? 0
  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    if (await attempt(() => request(`${base}/refund`, 'POST', { amount: value }), 'Refund dicatat.')) onClose()
    setBusy(false)
  }
  return <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose() }}>
    <DialogContent><form onSubmit={submit} className="space-y-4">
      <DialogHeader><DialogTitle>Catat refund</DialogTitle>
        <DialogDescription>Kembalikan dananya ke pembeli di luar aplikasi (transfer atau dasbor Duitku), lalu catat di sini. Tiket tidak ikut dibatalkan.{mails && ' Pemesan diberi tahu lewat email.'}</DialogDescription></DialogHeader>
      <div className="space-y-2 text-sm" role="radiogroup" aria-label="Jenis refund">
        <label className="flex items-center gap-2"><input type="radio" name="refund" checked={full} onChange={() => setFull(true)} />Penuh ({rupiah(order.refundable)})</label>
        <label className="flex items-center gap-2"><input type="radio" name="refund" checked={!full} onChange={() => setFull(false)} />Sebagian</label>
      </div>
      {!full && <div className="space-y-2"><Label htmlFor="refund-amount">Nominal</Label><MoneyInput id="refund-amount" autoFocus value={amount} onChange={setAmount} /></div>}
      <DialogFooter><Button type="button" variant="outline" disabled={busy} onClick={onClose}>Batal</Button>
        <Button type="submit" disabled={busy || value < 1 || value > order.refundable}>Catat refund</Button></DialogFooter>
    </form></DialogContent>
  </Dialog>
}

function BuyerDialog({ order, base, onClose }: { order: OrderDetail; base: string; onClose: () => void }) {
  const [form, setForm] = useState({ name: order.name, email: order.email, phone: order.phone ? `0${order.phone.slice(2)}` : '' })
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    try { await request(base, 'PATCH', form); toast.success('Data pemesan disimpan.'); onClose() }
    catch (failure) { toast.error(errorMessage(failure)) }
    finally { setBusy(false) }
  }
  const field = (key: keyof typeof form, label: string, props: Record<string, unknown> = {}) => <div className="space-y-2">
    <Label htmlFor={`buyer-${key}`}>{label}</Label><Input id={`buyer-${key}`} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} {...props} />
  </div>
  return <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose() }}>
    <DialogContent><form onSubmit={submit} className="space-y-4">
      <DialogHeader><DialogTitle>Ubah data pemesan</DialogTitle><DialogDescription>Perubahan tercatat di riwayat pesanan.</DialogDescription></DialogHeader>
      {field('name', 'Nama', { required: true, maxLength: 100, autoFocus: true })}
      {field('email', 'Email', { type: 'email', maxLength: 200 })}
      {field('phone', 'WhatsApp', { inputMode: 'tel', placeholder: '0812xxxxxxx' })}
      <DialogFooter><Button type="button" variant="outline" disabled={busy} onClick={onClose}>Batal</Button><Button type="submit" disabled={busy}>Simpan</Button></DialogFooter>
    </form></DialogContent>
  </Dialog>
}
