/** @jsxImportSource react */
import { AnswersSection } from '../AnswersSection'
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Ban, ExternalLink } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/ui/components/sheet'
import { Skeleton } from '@/ui/components/skeleton'
import { Textarea } from '@/ui/components/textarea'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { FormSheet } from '@/ui/FormSheet'
import { request, RequestError } from '@/ui/shared'
import { NOTES_MAX, ORDER_STATUS_LABELS, type AttendeeDetail, type EventDetail, type TicketCategory } from '../../contract'
import { errorMessage, formatDay, formatRange, formatTime, useCanManage } from '../format'
import { AttendeeStatusBadge } from '../orders/status'
import { useUnsavedForm } from '../Unsaved'

const localPhone = (phone: string) => phone ? `0${phone.slice(2)}` : ''

/** The attendee sheet (SPEC: "Peserta"): details, notes, ticket type, the ticket itself, and cancelling. */
export function AttendeeSheet({ event, attendeeId, onClose, onOpenOrder }: { event: EventDetail; attendeeId: number | null; onClose: () => void; onOpenOrder: (orderId: number) => void }) {
  const { data, error } = useQuery<AttendeeDetail>({ queryKey: [`/api/acara/${event.id}/peserta/${attendeeId}`], enabled: attendeeId !== null })
  const canManage = useCanManage()
  const attendee = data && data.id === attendeeId ? data : null
  if (attendeeId === null) return null
  if (!attendee) return <Sheet open onOpenChange={(o) => { if (!o) onClose() }}>
    <SheetContent className="w-full sm:max-w-xl"><SheetHeader><SheetTitle>Peserta</SheetTitle><SheetDescription>Memuat…</SheetDescription></SheetHeader>
      <div className="space-y-3 p-4">{error ? <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert> : <><Skeleton className="h-9 w-full" /><Skeleton className="h-9 w-full" /></>}</div>
    </SheetContent>
  </Sheet>
  return canManage ? <EditAttendee key={attendee.id} event={event} attendee={attendee} onClose={onClose} onOpenOrder={onOpenOrder} />
    : <Sheet open onOpenChange={(o) => { if (!o) onClose() }}>
      <SheetContent className="w-full gap-0 p-0 sm:max-w-xl">
        <SheetHeader className="border-b"><SheetTitle>{attendee.name}</SheetTitle><SheetDescription>{attendee.ticket}</SheetDescription></SheetHeader>
        <div className="space-y-5 overflow-y-auto p-4 text-sm">
          <Facts event={event} attendee={attendee} onOpenOrder={onOpenOrder} />
          <dl className="grid gap-2 sm:grid-cols-2">
            <div><dt className="text-muted-foreground">Email</dt><dd>{attendee.email || '—'}</dd></div>
            <div><dt className="text-muted-foreground">WhatsApp</dt><dd>{attendee.phone ? `+${attendee.phone}` : '—'}</dd></div>
          </dl>
          {attendee.notes && <div><p className="text-muted-foreground">Catatan internal</p><p className="whitespace-pre-line">{attendee.notes}</p></div>}
        </div>
      </SheetContent>
    </Sheet>
}

function Facts({ event, attendee, onOpenOrder }: { event: EventDetail; attendee: AttendeeDetail; onOpenOrder: (orderId: number) => void }) {
  const ticketUrl = `/pesanan/${attendee.order_code}/tiket/${attendee.code}?t=${encodeURIComponent(attendee.order_token)}`
  return <div className="space-y-3">
    <div className="flex flex-wrap items-center gap-2"><AttendeeStatusBadge status={attendee.status} /><span className="font-mono text-sm text-muted-foreground">{attendee.code}</span></div>
    <dl className="grid gap-2 text-sm sm:grid-cols-2">
      <div><dt className="text-muted-foreground">Jadwal</dt><dd>{formatRange(attendee.date_starts_at, attendee.date_ends_at, event.timezone)}{attendee.date_label ? ` · ${attendee.date_label}` : ''}</dd></div>
      <div><dt className="text-muted-foreground">Pesanan</dt><dd><button type="button" className="font-mono hover:underline" onClick={() => onOpenOrder(attendee.order_id)}>{attendee.order_code}</button> · {attendee.order_name} · {ORDER_STATUS_LABELS[attendee.order_status]}</dd></div>
    </dl>
    {attendee.status !== 'cancelled' && <Button variant="outline" size="sm" asChild><a href={ticketUrl} target="_blank" rel="noreferrer"><ExternalLink />Buka tiket</a></Button>}
    <AnswersSection eventId={event.id} answers={attendee.answers} scope={{ kind: 'attendee', attendeeId: attendee.id, ticketId: attendee.ticket_type_id }} />
    <div className="space-y-1.5">
      <p className="text-sm font-medium">Riwayat check-in</p>
      {attendee.checkins.length === 0 ? <p className="text-sm text-muted-foreground">Belum pernah check-in.</p>
        : <ul className="space-y-1 text-sm">{attendee.checkins.map((entry) => <li key={entry.id} className="flex flex-wrap justify-between gap-2">
          <span>{entry.action === 'in' ? 'Masuk' : 'Keluar'} · {entry.list}</span>
          <span className="text-muted-foreground">{formatDay(entry.created_at, event.timezone)}, {formatTime(entry.created_at, event.timezone)} · {entry.actor}</span>
        </li>)}</ul>}
    </div>
  </div>
}

function EditAttendee({ event, attendee, onClose, onOpenOrder }: { event: EventDetail; attendee: AttendeeDetail; onClose: () => void; onOpenOrder: (orderId: number) => void }) {
  const initial = { name: attendee.name, email: attendee.email, phone: localPhone(attendee.phone), notes: attendee.notes }
  const [form, setForm] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [target, setTarget] = useState('')
  const dirty = JSON.stringify(form) !== JSON.stringify(initial) || target !== ''
  const { ask, question } = useUnsavedForm(dirty, busy)
  const base = `/api/admin/acara/${event.id}/peserta/${attendee.id}`

  async function save() {
    setBusy(true)
    try { await request(base, 'PATCH', form); toast.success('Data peserta disimpan.'); onClose() }
    catch (failure) { toast.error(errorMessage(failure)) }
    finally { setBusy(false) }
  }

  return <FormSheet open onOpenChange={(o) => { if (!o) onClose() }} title={attendee.name} description={attendee.ticket} dirty={dirty} busy={busy} onSubmit={() => void save()}
    footer={attendee.status !== 'cancelled' && <Button type="button" variant="ghost" className="text-destructive" onClick={() => setCancelling(true)}><Ban />Batalkan peserta</Button>}>
    <Facts event={event} attendee={attendee} onOpenOrder={(id) => ask(() => onOpenOrder(id))} />
    {question}
    <div className="space-y-2"><Label htmlFor="attendee-name">Nama</Label><Input id="attendee-name" required maxLength={100} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="space-y-2"><Label htmlFor="attendee-email">Email</Label><Input id="attendee-email" type="email" maxLength={200} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
      <div className="space-y-2"><Label htmlFor="attendee-phone">WhatsApp</Label><Input id="attendee-phone" inputMode="tel" placeholder="0812xxxxxxx" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
    </div>
    <div className="space-y-2"><Label htmlFor="attendee-notes">Catatan internal</Label>
      <Textarea id="attendee-notes" rows={3} maxLength={NOTES_MAX} placeholder="Hanya terlihat oleh tim Anda." value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></div>
    {attendee.status !== 'cancelled' && <ChangeTicket event={event} attendee={attendee} target={target} setTarget={setTarget} />}
    <ConfirmDialog open={cancelling} onOpenChange={setCancelling} destructive confirmLabel="Batalkan peserta" cancelLabel="Kembali" title={`Batalkan ${attendee.name}?`}
      description="Tiketnya tidak berlaku lagi dan kursinya dilepas. Jumlah yang dibayar pesanan tidak berubah; catat refund dari pesanan bila perlu."
      onConfirm={async () => { await request(`${base}/batal`, 'POST'); toast.success('Peserta dibatalkan.'); onClose() }} />
  </FormSheet>
}

/** Moves the attendee to another ticket type; asks before going past a full ticket. */
function ChangeTicket({ event, attendee, target, setTarget }: { event: EventDetail; attendee: AttendeeDetail; target: string; setTarget: (id: string) => void }) {
  const { data: categories } = useQuery<TicketCategory[]>({ queryKey: [`/api/acara/${event.id}/tiket`] })
  const options = (categories ?? []).flatMap((c) => c.tickets).filter((t) => t.kind === 'ticket' && t.price_type !== 'tiered' && t.id !== attendee.ticket_type_id)
  const [full, setFull] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => setTarget(''), [attendee.ticket_type_id, setTarget])
  if (options.length === 0) return null

  async function change(override = false) {
    setBusy(true)
    try { await request(`/api/admin/acara/${event.id}/peserta/${attendee.id}/tiket`, 'POST', { ticket_type_id: Number(target), override }); toast.success('Tiket peserta diganti.'); setTarget('') }
    catch (failure) {
      if (failure instanceof RequestError && (failure.data as { full?: boolean }).full) setFull(failure.message)
      else toast.error(errorMessage(failure))
    } finally { setBusy(false) }
  }

  return <div className="space-y-2 rounded-lg border p-3">
    <p className="text-sm font-medium">Ganti jenis tiket</p>
    <p className="text-xs text-muted-foreground">Kursi dan jumlah yang dibayar tetap; hanya jenis tiketnya yang berubah.</p>
    <div className="flex gap-2">
      <Select value={target} onValueChange={setTarget}>
        <SelectTrigger className="min-w-0 flex-1" aria-label="Tiket baru"><SelectValue placeholder="Pilih tiket" /></SelectTrigger>
        <SelectContent>{options.map((t) => <SelectItem key={t.id} value={String(t.id)}>{t.name}</SelectItem>)}</SelectContent>
      </Select>
      <Button type="button" variant="outline" disabled={!target || busy} onClick={() => void change()}>Ganti</Button>
    </div>
    <ConfirmDialog open={full !== null} onOpenChange={(o) => { if (!o) setFull(null) }} title="Tiket penuh" confirmLabel="Ganti tetap (lewati kuota)"
      description={`${full ?? ''} Anda tetap bisa memindahkan peserta ini; tindakan ini tercatat di riwayat pesanan.`} onConfirm={() => change(true)} />
  </div>
}
