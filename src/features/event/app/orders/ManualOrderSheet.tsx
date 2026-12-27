/** @jsxImportSource react */
import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { FormSheet } from '@/ui/FormSheet'
import { request, RequestError } from '@/ui/shared'
import { MANUAL_PAYMENT_LABELS, type EventDetail, type ManualPayment, type ReserveItem, type TicketCategory, type TicketType } from '../../contract'
import type { ScheduleDate } from '../../dates'
import { errorMessage, formatRange } from '../format'
import { CountInput, MoneyInput, rupiah } from '../money'
import { useUnsavedForm } from '../Unsaved'

type Line = { quantity: number | null; tier_id: number | null; amount: number | null }

/** The dates an order may be added to: the event's own, or a recurring event's active ones (upcoming, if any are). */
export function useDateChoices(event: EventDetail): DateChoice[] {
  const { data: dates } = useQuery<ScheduleDate[]>({ queryKey: [`/api/acara/${event.id}/jadwal`], enabled: event.kind === 'recurring' })
  return useMemo(() => {
    if (event.kind === 'single') return event.single_date ? [event.single_date] : []
    const active = (dates ?? []).filter((d) => d.status === 'active')
    const upcoming = active.filter((d) => Date.parse(d.ends_at) > Date.now())
    return upcoming.length ? upcoming : active
  }, [event, dates])
}
type DateChoice = Pick<ScheduleDate, 'id' | 'starts_at' | 'ends_at' | 'label'>

/** Which date of a recurring event; nothing for a single one. */
export function DatePicker({ event, choices, value, onChange }: { event: EventDetail; choices: DateChoice[]; value: number | null; onChange: (id: number) => void }) {
  if (event.kind !== 'recurring') return null
  return <div className="space-y-2">
    <Label htmlFor="manual-date">Jadwal</Label>
    {choices.length === 0 ? <p className="text-sm text-muted-foreground">Belum ada jadwal aktif.</p>
      : <Select value={value === null ? '' : String(value)} onValueChange={(v) => onChange(Number(v))}>
        <SelectTrigger id="manual-date" className="w-full"><SelectValue /></SelectTrigger>
        <SelectContent>{choices.map((d) => <SelectItem key={d.id} value={String(d.id)}>{formatRange(d.starts_at, d.ends_at, event.timezone)}{d.label ? ` · ${d.label}` : ''}</SelectItem>)}</SelectContent>
      </Select>}
  </div>
}

export function PaymentPicker({ value, onChange }: { value: ManualPayment; onChange: (value: ManualPayment) => void }) {
  return <div className="grid gap-2 sm:grid-cols-2" role="radiogroup">{(Object.keys(MANUAL_PAYMENT_LABELS) as ManualPayment[]).map((option) => <label key={option} className="flex items-center gap-2 rounded-md border px-3 py-2 text-sm has-[:checked]:border-primary has-[:checked]:bg-primary/5">
          <input type="radio" name="manual-payment" checked={value === option} onChange={() => onChange(option)} />{MANUAL_PAYMENT_LABELS[option]}
        </label>)}</div>
}

/**
 * Buat pesanan manual (and Tambah peserta, the same form from the attendee list): a date, tickets and quantities,
 * the buyer, and how it was paid. When a ticket or the date is full, asks whether to add it anyway.
 */
export function ManualOrderSheet({ event, mode, onClose, onCreated }: { event: EventDetail; mode: 'order' | 'attendee'; onClose: () => void; onCreated: (id: number) => void }) {
  const { data: categories } = useQuery<TicketCategory[]>({ queryKey: [`/api/acara/${event.id}/tiket`] })
  const choices = useDateChoices(event)
  const [dateId, setDateId] = useState<number | null>(null)
  const date = dateId ?? choices[0]?.id ?? null
  const [lines, setLines] = useState<Record<number, Line>>({})
  const [contact, setContact] = useState({ name: '', email: '', phone: '' })
  const [payment, setPayment] = useState<ManualPayment>('cash')
  const [busy, setBusy] = useState(false)
  const [full, setFull] = useState<string | null>(null)

  const tickets = (categories ?? []).flatMap((c) => c.tickets)
  const chosen = tickets.flatMap((ticket) => {
    const line = lines[ticket.id]
    return line?.quantity ? [{ ticket, line: line as Line & { quantity: number } }] : []
  })
  const priceOf = (ticket: TicketType, line: Line) => payment === 'free' ? 0
    : ticket.price_type === 'paid' ? ticket.price
      : ticket.price_type === 'tiered' ? ticket.tiers.find((t) => t.id === line.tier_id)?.price ?? 0
        : ticket.price_type === 'donation' ? line.amount ?? ticket.min_donation : 0
  const total = chosen.reduce((sum, { ticket, line }) => sum + priceOf(ticket, line) * line.quantity, 0)
  const dirty = chosen.length > 0 || contact.name !== ''
  useUnsavedForm(dirty, busy)
  const set = (id: number, patch: Partial<Line>) => setLines((current) => ({ ...current, [id]: { ...(current[id] ?? { quantity: null, tier_id: null, amount: null }), ...patch } }))

  async function submit(override = false) {
    if (date === null) return toast.error('Pilih jadwal.')
    if (!chosen.length) return toast.error('Isi jumlah setidaknya satu tiket.')
    const missingTier = chosen.find(({ ticket, line }) => ticket.price_type === 'tiered' && line.tier_id === null)
    if (missingTier) return toast.error(`Pilih tingkat harga untuk ${missingTier.ticket.name}.`)
    const items: ReserveItem[] = chosen.map(({ ticket, line }) => ({
      ticket_type_id: ticket.id, quantity: line.quantity,
      ...(line.tier_id !== null ? { tier_id: line.tier_id } : {}), ...(ticket.price_type === 'donation' && line.amount !== null ? { amount: line.amount } : {}),
    }))
    setBusy(true)
    try {
      const created = await request<{ id: number; code: string }>(`/api/admin/acara/${event.id}/pesanan`, 'POST', { date_id: date, items, ...contact, payment, override })
      toast.success(`Pesanan ${created.code} dibuat.`)
      onCreated(created.id)
    } catch (failure) {
      if (failure instanceof RequestError && (failure.data as { full?: boolean }).full) setFull(failure.message)
      else toast.error(errorMessage(failure))
    } finally { setBusy(false) }
  }

  const attendee = mode === 'attendee'
  return <>
    <FormSheet open onOpenChange={(o) => { if (!o) onClose() }} dirty={dirty} busy={busy} onSubmit={() => void submit()} wide
      title={attendee ? 'Tambah peserta' : 'Buat pesanan manual'} submitLabel={attendee ? 'Tambah peserta' : 'Buat pesanan'}
      description={attendee ? 'Untuk tamu undangan, pembeli di tempat, atau pembayaran di luar aplikasi. Setiap tiket menjadi satu peserta atas nama ini; ubah namanya nanti dari daftar peserta.'
        : 'Untuk penjualan di tempat atau lewat chat. Tiket yang disembunyikan atau di luar masa jual tetap bisa dipilih.'}>
      <DatePicker event={event} choices={choices} value={date} onChange={setDateId} />

      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-medium">Tiket</legend>
        {categories && tickets.length === 0 && <Alert><AlertDescription>Acara ini belum punya tiket.</AlertDescription></Alert>}
        <ul className="divide-y rounded-lg border">{tickets.map((ticket) => {
          const line = lines[ticket.id]
          return <li key={ticket.id} className="space-y-2 px-3 py-2">
            <div className="flex items-center gap-3">
              <div className="min-w-0 flex-1"><p className="text-sm font-medium">{ticket.name}</p>
                <p className="text-xs text-muted-foreground">{ticket.kind === 'product' ? 'Produk · ' : ''}{ticket.price_type === 'paid' ? rupiah(ticket.price) : ticket.price_type === 'free' ? 'Gratis' : ticket.price_type === 'donation' ? 'Donasi' : 'Bertingkat'}{ticket.hidden ? ' · tersembunyi' : ''}</p></div>
              <CountInput className="w-20" aria-label={`Jumlah ${ticket.name}`} placeholder="0" value={line?.quantity ?? null} onChange={(quantity) => set(ticket.id, { quantity: quantity && Math.min(quantity, 100) })} />
            </div>
            {!!line?.quantity && ticket.price_type === 'tiered' && <Select value={line.tier_id === null ? '' : String(line.tier_id)} onValueChange={(v) => set(ticket.id, { tier_id: Number(v) })}>
              <SelectTrigger className="w-full" aria-label={`Tingkat harga ${ticket.name}`}><SelectValue placeholder="Pilih tingkat harga" /></SelectTrigger>
              <SelectContent>{ticket.tiers.filter((t) => t.id !== undefined).map((t) => <SelectItem key={t.id} value={String(t.id)}>{t.name} · {rupiah(t.price)}</SelectItem>)}</SelectContent>
            </Select>}
            {!!line?.quantity && ticket.price_type === 'donation' && payment !== 'free' && <MoneyInput aria-label={`Donasi per tiket ${ticket.name}`} placeholder={String(ticket.min_donation)} value={line.amount} onChange={(amount) => set(ticket.id, { amount })} />}
          </li>
        })}</ul>
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="mb-2 text-sm font-medium">{attendee ? 'Peserta' : 'Pemesan'}</legend>
        <div className="space-y-2"><Label htmlFor="manual-name">Nama</Label><Input id="manual-name" required maxLength={100} value={contact.name} onChange={(e) => setContact({ ...contact, name: e.target.value })} /></div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-2"><Label htmlFor="manual-email">Email (opsional)</Label><Input id="manual-email" type="email" maxLength={200} value={contact.email} onChange={(e) => setContact({ ...contact, email: e.target.value })} /></div>
          <div className="space-y-2"><Label htmlFor="manual-phone">WhatsApp (opsional)</Label><Input id="manual-phone" inputMode="tel" placeholder="0812xxxxxxx" value={contact.phone} onChange={(e) => setContact({ ...contact, phone: e.target.value })} /></div>
        </div>
        {event.mail_ready && contact.email && <p className="text-sm text-muted-foreground">{payment === 'unpaid' ? 'Instruksi transfer' : 'Link tiket'} dikirim ke email ini setelah pesanan dibuat.</p>}
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-medium">Pembayaran</legend>
        <PaymentPicker value={payment} onChange={setPayment} />
        {payment === 'unpaid' && <p className="text-sm text-muted-foreground">Tiket terbit sebagai belum lunas dan ditahan sampai jadwal selesai. Tandai lunas dari pesanan setelah uangnya diterima.</p>}
        <p className="flex justify-between border-t pt-2 text-sm font-semibold"><span>Total</span><span className="tabular-nums">{rupiah(total)}</span></p>
        {event.kind === 'recurring' && payment !== 'free' && <p className="text-xs text-muted-foreground">Harga khusus jadwal, jika ada, dipakai saat pesanan dibuat.</p>}
      </fieldset>
    </FormSheet>
    <ConfirmDialog open={full !== null} onOpenChange={(o) => { if (!o) setFull(null) }} title="Kuota tidak cukup" confirmLabel="Tambahkan tetap (lewati kuota)"
      description={`${full ?? ''} Anda tetap bisa menambahkannya; tindakan ini tercatat di riwayat pesanan.`}
      onConfirm={() => submit(true)} />
  </>
}
