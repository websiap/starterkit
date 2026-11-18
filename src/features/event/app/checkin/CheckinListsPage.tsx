/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Copy, ExternalLink, KeyRound, Pencil, Plus, ScanLine, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { Textarea } from '@/ui/components/textarea'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import { CHECKIN_STATE_LABELS, type CheckinList, type CheckinListInput, type EventDetail, type TicketCategory } from '../../contract'
import type { ScheduleDate } from '../../dates'
import { EventWorkspace, useEvent } from '../EventWorkspace'
import { errorMessage, formatDay, formatRange, formatTime, toLocalInput, useCanManage } from '../format'
import { copyText } from '../orders/OrderSheet'

/** `/app/acara/:id/checkin` (SPEC: "Daftar check-in"). */
export default function CheckinListsPage() {
  return <EventWorkspace><CheckinLists /></EventWorkspace>
}

const linkOf = (list: CheckinList) => `${location.origin}/checkin/${list.code}`
const STATE_TONES = { active: 'success', not_open: 'warning', closed: 'secondary' } as const

function CheckinLists() {
  const event = useEvent()
  const canManage = useCanManage()
  const { data: lists, error } = useQuery<CheckinList[]>({ queryKey: [`/api/acara/${event.id}/checkin`], refetchInterval: 30_000 })
  const { data: categories } = useQuery<TicketCategory[]>({ queryKey: [`/api/acara/${event.id}/tiket`] })
  const { data: dates } = useQuery<ScheduleDate[]>({ queryKey: [`/api/acara/${event.id}/jadwal`], enabled: event.kind === 'recurring' })
  const [editing, setEditing] = useState<CheckinList | 'new' | null>(null)
  const [removing, setRemoving] = useState<CheckinList | null>(null)
  const [resetting, setResetting] = useState<CheckinList | null>(null)
  const tickets = (categories ?? []).flatMap((c) => c.tickets).filter((t) => t.kind === 'ticket')
  const base = `/api/admin/acara/${event.id}/checkin`

  function scopeLabel(list: CheckinList) {
    const ticketText = list.ticket_type_ids === null ? 'Semua tiket' : list.ticket_type_ids.length === 1 ? tickets.find((t) => t.id === list.ticket_type_ids![0])?.name ?? '1 tiket' : `${list.ticket_type_ids.length} tiket`
    const date = list.date_id === null ? null : dates?.find((d) => d.id === list.date_id)
    return event.kind === 'recurring' ? `${ticketText} · ${date ? formatRange(date.starts_at, date.ends_at, event.timezone) : 'Semua jadwal'}` : ticketText
  }
  function windowLabel(list: CheckinList) {
    const at = (iso: string) => `${formatDay(iso, event.timezone)}, ${formatTime(iso, event.timezone)}`
    if (list.state === 'not_open' && list.opens_at) return `Dibuka ${at(list.opens_at)}`
    if (list.state === 'closed' && list.closes_at) return `Ditutup ${at(list.closes_at)}`
    return list.closes_at ? `Sampai ${at(list.closes_at)}` : 'Selalu terbuka'
  }

  return <div className="space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-1"><h2 className="text-xl font-semibold">Daftar check-in</h2>
        <p className="text-sm text-muted-foreground">Setiap daftar punya tautan sendiri untuk petugas di pintu masuk. Petugas tanpa akun masuk dengan kode akses 6 angka.</p></div>
      {canManage && <Button onClick={() => setEditing('new')}><Plus />Buat daftar</Button>}
    </div>
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {!lists && !error && <Skeleton className="h-40 w-full rounded-xl" />}
    <div className="grid gap-4 md:grid-cols-2">{lists?.map((list) => {
      const percent = list.total ? Math.round((list.checked_in / list.total) * 100) : 0
      return <section key={list.id} className="flex flex-col gap-4 rounded-xl border bg-card p-5" aria-labelledby={`list-${list.id}`}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2"><h3 id={`list-${list.id}`} className="font-semibold">{list.name}</h3><Badge variant={STATE_TONES[list.state]}>{CHECKIN_STATE_LABELS[list.state]}</Badge></div>
            <p className="text-sm text-muted-foreground">{scopeLabel(list)} · {windowLabel(list)}</p>
            {list.description && <p className="text-sm">{list.description}</p>}
          </div>
          <RowActions label={`Aksi untuk ${list.name}`} actions={[
            { label: 'Buka check-in', icon: ExternalLink, to: linkOf(list), external: true },
            { label: 'Salin link check-in', icon: Copy, onSelect: () => void copyText(linkOf(list), 'Tautan check-in disalin.') },
            { label: 'Ubah', icon: Pencil, hidden: !canManage, onSelect: () => setEditing(list) },
            { label: 'Ganti kode akses', icon: KeyRound, hidden: !canManage, onSelect: () => setResetting(list) },
          ]} danger={canManage ? [{ label: 'Hapus', icon: Trash2, hidden: lists.length <= 1, onSelect: () => setRemoving(list) }] : []} />
        </div>
        <div className="space-y-1.5">
          <div className="flex justify-between text-sm"><span>Sudah masuk</span><span className="tabular-nums font-medium">{list.checked_in} / {list.total}</span></div>
          <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label={`${list.name}: ${percent}% sudah masuk`}>
            <div className="h-full rounded-full bg-success transition-all" style={{ width: `${percent}%` }} />
          </div>
        </div>
        <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t pt-4">
          <div className="text-sm"><span className="text-muted-foreground">Kode akses </span><span className="font-mono text-base font-semibold tracking-widest">{list.access_code}</span>
            <Button variant="ghost" size="icon" className="size-7" aria-label="Salin kode akses" onClick={() => void copyText(list.access_code, 'Kode akses disalin.')}><Copy /></Button></div>
          <Button asChild><a href={linkOf(list)} target="_blank" rel="noreferrer"><ScanLine />Buka check-in</a></Button>
        </div>
      </section>
    })}</div>

    {editing && <ListDialog key={editing === 'new' ? 'new' : editing.id} event={event} list={editing === 'new' ? null : editing} tickets={tickets} dates={dates ?? []} onClose={() => setEditing(null)} />}
    <ConfirmDialog open={removing !== null} onOpenChange={(o) => { if (!o) setRemoving(null) }} destructive confirmLabel="Hapus" title={`Hapus daftar “${removing?.name ?? ''}”?`}
      description="Tautan dan riwayat check-in daftar ini ikut terhapus. Petugas yang memakai tautannya tidak bisa lagi memindai."
      onConfirm={async () => { if (removing) { await request(`${base}/${removing.id}`, 'DELETE'); toast.success('Daftar check-in dihapus.') } }} />
    <ConfirmDialog open={resetting !== null} onOpenChange={(o) => { if (!o) setResetting(null) }} confirmLabel="Ganti kode" title="Ganti kode akses?"
      description="Petugas yang sudah masuk lewat tautan harus memasukkan kode baru. Petugas yang login dengan akun tidak terpengaruh."
      onConfirm={async () => { if (resetting) { const { access_code } = await request<{ access_code: string }>(`${base}/${resetting.id}/kode`, 'POST'); toast.success(`Kode akses baru: ${access_code}`) } }} />
  </div>
}

function ListDialog({ event, list, tickets, dates, onClose }: { event: EventDetail; list: CheckinList | null; tickets: { id: number; name: string }[]; dates: ScheduleDate[]; onClose: () => void }) {
  const tz = event.timezone
  const [form, setForm] = useState<CheckinListInput>(() => ({
    name: list?.name ?? '', description: list?.description ?? '', ticket_type_ids: list?.ticket_type_ids ?? null, date_id: list?.date_id ?? null,
    opens_at: list?.opens_at ? toLocalInput(list.opens_at, tz) : null, closes_at: list?.closes_at ? toLocalInput(list.closes_at, tz) : null,
    show_order: list?.show_order ?? true, show_notes: list?.show_notes ?? false, show_answers: list?.show_answers ?? false,
  }))
  const [busy, setBusy] = useState(false)
  const set = (patch: Partial<CheckinListInput>) => setForm((current) => ({ ...current, ...patch }))
  const picked = form.ticket_type_ids ?? []
  const activeDates = dates.filter((d) => d.status === 'active')

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      await request(list ? `/api/admin/acara/${event.id}/checkin/${list.id}` : `/api/admin/acara/${event.id}/checkin`, list ? 'PUT' : 'POST', form)
      toast.success(list ? 'Daftar check-in disimpan.' : 'Daftar check-in dibuat.'); onClose()
    } catch (failure) { toast.error(errorMessage(failure)) } finally { setBusy(false) }
  }

  return <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose() }}>
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg"><form onSubmit={submit} className="space-y-4">
      <DialogHeader><DialogTitle>{list ? 'Ubah daftar check-in' : 'Daftar check-in baru'}</DialogTitle>
        <DialogDescription>Misalnya satu daftar per pintu masuk, per sesi, atau khusus tamu VIP.</DialogDescription></DialogHeader>
      <div className="space-y-2"><Label htmlFor="list-name">Nama</Label><Input id="list-name" required autoFocus maxLength={100} placeholder="Pintu utama" value={form.name} onChange={(e) => set({ name: e.target.value })} /></div>
      <div className="space-y-2"><Label htmlFor="list-description">Petunjuk untuk petugas</Label><Textarea id="list-description" rows={2} maxLength={1000} placeholder="Cek gelang VIP sebelum memindai." value={form.description} onChange={(e) => set({ description: e.target.value })} /></div>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Tiket</legend>
        <label className="flex items-center gap-2 text-sm"><input type="radio" name="list-tickets" checked={form.ticket_type_ids === null} onChange={() => set({ ticket_type_ids: null })} />Semua tiket</label>
        <label className="flex items-center gap-2 text-sm"><input type="radio" name="list-tickets" checked={form.ticket_type_ids !== null} onChange={() => set({ ticket_type_ids: tickets[0] ? [tickets[0].id] : [] })} />Tiket tertentu</label>
        {form.ticket_type_ids !== null && <div className="ml-6 space-y-1.5">{tickets.map((t) => <label key={t.id} className="flex items-center gap-2 text-sm">
          <Checkbox checked={picked.includes(t.id)} onCheckedChange={(v) => set({ ticket_type_ids: v === true ? [...picked, t.id] : picked.filter((id) => id !== t.id) })} />{t.name}
        </label>)}</div>}
      </fieldset>

      {event.kind === 'recurring' && <div className="space-y-2">
        <Label htmlFor="list-date">Jadwal</Label>
        <Select value={form.date_id === null ? 'all' : String(form.date_id)} onValueChange={(v) => set({ date_id: v === 'all' ? null : Number(v) })}>
          <SelectTrigger id="list-date" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">Semua jadwal (tiket diterima pada hari jadwalnya)</SelectItem>
            {activeDates.map((d) => <SelectItem key={d.id} value={String(d.id)}>{formatRange(d.starts_at, d.ends_at, tz)}{d.label ? ` · ${d.label}` : ''}</SelectItem>)}</SelectContent>
        </Select>
      </div>}

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-2"><Label htmlFor="list-opens">Dibuka (opsional)</Label><Input id="list-opens" type="datetime-local" value={form.opens_at ?? ''} onChange={(e) => set({ opens_at: e.target.value || null })} /></div>
        <div className="space-y-2"><Label htmlFor="list-closes">Ditutup (opsional)</Label><Input id="list-closes" type="datetime-local" value={form.closes_at ?? ''} onChange={(e) => set({ closes_at: e.target.value || null })} /></div>
      </div>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Yang dilihat petugas tanpa akun</legend>
        <label className="flex items-center gap-2 text-sm"><Checkbox checked={form.show_order} onCheckedChange={(v) => set({ show_order: v === true })} />Data pesanan (kode, pemesan, email, WhatsApp)</label>
        <label className="flex items-center gap-2 text-sm"><Checkbox checked={form.show_notes} onCheckedChange={(v) => set({ show_notes: v === true })} />Catatan internal peserta</label>
        <label className="flex items-center gap-2 text-sm"><Checkbox checked={form.show_answers} onCheckedChange={(v) => set({ show_answers: v === true })} />Jawaban pertanyaan pendaftaran</label>
        <p className="text-xs text-muted-foreground">Petugas yang login dengan akun selalu melihat semuanya.</p>
      </fieldset>

      <DialogFooter><Button type="button" variant="outline" disabled={busy} onClick={onClose}>Batal</Button><Button type="submit" disabled={busy || (form.ticket_type_ids !== null && picked.length === 0)}>Simpan</Button></DialogFooter>
    </form></DialogContent>
  </Dialog>
}
