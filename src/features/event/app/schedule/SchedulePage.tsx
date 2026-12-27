/** @jsxImportSource react */
import { useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { CalendarClock, CalendarPlus, ChevronLeft, ChevronRight, LayoutDashboard, Pencil, Repeat, RotateCcw, Trash2, XCircle } from 'lucide-react'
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
import { Switch } from '@/ui/components/switch'
import { Tabs, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import { cn } from '@/ui/utils'
import type { BulkDateAction, EventDetail } from '../../contract'
import type { ScheduleDate } from '../../dates'
import { describeRule, fromUtc, TIMEZONES } from '../../recurrence'
import { EventWorkspace, useEvent } from '../EventWorkspace'
import { formatDay, formatMonth, formatShortDay, formatTime, toLocalInput, useCanManage } from '../format'
import { CountInput } from '../money'
import { CancelDatesDialog, ReopenDatesDialog, timesOf, useMove } from './DateChangeDialogs'
import { RuleSheet } from './RuleSheet'

/** `/app/acara/:id/jadwal` (SPEC: "Jadwal"). */
export default function SchedulePage() {
  return <EventWorkspace><Schedule /></EventWorkspace>
}

function Schedule() {
  const event = useEvent()
  const canManage = useCanManage()
  const { data: dates, error } = useQuery<ScheduleDate[]>({ queryKey: [`/api/acara/${event.id}/jadwal`] })
  const [view, setView] = useState<'daftar' | 'kalender'>('daftar')
  const [showPast, setShowPast] = useState(false)
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [ruleOpen, setRuleOpen] = useState(false)
  const [ruleKey, setRuleKey] = useState(0)
  const [dateDialog, setDateDialog] = useState<ScheduleDate | 'new' | null>(null)
  const [bulk, setBulk] = useState<EditAction | null>(null)
  const [closing, setClosing] = useState<{ action: 'cancel' | 'reopen'; ids: number[] } | null>(null)
  const [removing, setRemoving] = useState<ScheduleDate | null>(null)
  const now = Date.now()
  const shown = useMemo(() => (dates ?? []).filter((d) => showPast || Date.parse(d.ends_at) >= now), [dates, showPast, now])
  const pastCount = (dates ?? []).length - (dates ?? []).filter((d) => Date.parse(d.ends_at) >= now).length

  const toggle = (ids: number[], on: boolean) => setSelected((current) => { const next = new Set(current); for (const id of ids) { if (on) next.add(id); else next.delete(id) } return next })
  const chosen = (dates ?? []).filter((d) => selected.has(d.id))
  const inStatus = (status: ScheduleDate['status']) => chosen.filter((d) => d.status === status).map((d) => d.id)

  return <div className="space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-1"><h2 className="text-xl font-semibold">Jadwal</h2><p className="text-sm text-muted-foreground">Tanggal dan jam acara berulang ini. Setiap tanggal bisa diubah, dibatalkan, atau diberi harga khusus.</p></div>
      {canManage && <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => setDateDialog('new')}><CalendarPlus />Tambah tanggal</Button>
        <Button onClick={() => { setRuleKey(Date.now()); setRuleOpen(true) }}><Repeat />{event.recurrence ? 'Ubah jadwal berulang' : 'Atur jadwal berulang'}</Button>
      </div>}
    </div>

    {event.recurrence && <div className="flex items-start gap-3 rounded-lg border bg-card p-4"><Repeat className="mt-0.5 size-4 shrink-0 text-muted-foreground" /><p className="text-sm">{describeRule(event.recurrence, event.timezone)}</p></div>}

    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {!dates && !error && <Skeleton className="h-64 w-full rounded-xl" />}
    {dates && dates.length === 0 && <EmptyState icon={CalendarClock} title="Belum ada jadwal"
      description="Atur jadwal berulang (mis. setiap Sabtu pukul 09.00), atau tambahkan tanggal satu per satu."
      action={canManage && <Button onClick={() => { setRuleKey(Date.now()); setRuleOpen(true) }}><Repeat />Atur jadwal berulang</Button>} />}

    {dates && dates.length > 0 && <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs value={view} onValueChange={(v) => setView(v as typeof view)}><TabsList><TabsTrigger value="daftar">Daftar</TabsTrigger><TabsTrigger value="kalender">Kalender</TabsTrigger></TabsList></Tabs>
        {view === 'daftar' && pastCount > 0 && <label className="flex items-center gap-2 text-sm"><Switch checked={showPast} onCheckedChange={setShowPast} />Tampilkan {pastCount} jadwal yang sudah lewat</label>}
      </div>

      {canManage && selected.size > 0 && <div className="sticky top-2 z-20 flex flex-wrap items-center gap-2 rounded-lg border bg-background p-2 shadow-sm">
        <span className="px-2 text-sm font-medium">{selected.size} dipilih</span>
        <Button size="sm" variant="outline" onClick={() => setBulk('capacity')}>Ubah kapasitas</Button>
        <Button size="sm" variant="outline" onClick={() => setBulk('shift')}>Geser waktu</Button>
        <Button size="sm" variant="outline" onClick={() => setBulk('duration')}>Ubah durasi</Button>
        <Button size="sm" variant="outline" disabled={inStatus('cancelled').length === 0} onClick={() => setClosing({ action: 'reopen', ids: inStatus('cancelled') })}>Buka lagi</Button>
        <Button size="sm" variant="outline" className="text-destructive" disabled={inStatus('active').length === 0} onClick={() => setClosing({ action: 'cancel', ids: inStatus('active') })}>Batalkan</Button>
        <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>Batal pilih</Button>
      </div>}

      {view === 'daftar'
        ? <DateList event={event} dates={shown} selected={selected} toggle={toggle} canManage={canManage}
          actions={(date) => <RowActions label={`Aksi untuk jadwal ${formatDay(date.starts_at, event.timezone)}`} actions={[
            { label: 'Dasbor tanggal', icon: LayoutDashboard, to: `/app/acara/${event.id}/jadwal/${date.id}` },
            { label: 'Ubah', icon: Pencil, hidden: !canManage, onSelect: () => setDateDialog(date) },
            { label: 'Batalkan tanggal', icon: XCircle, hidden: !canManage || date.status === 'cancelled', onSelect: () => setClosing({ action: 'cancel', ids: [date.id] }) },
            { label: 'Buka lagi untuk penjualan', icon: RotateCcw, hidden: !canManage || date.status === 'active', onSelect: () => setClosing({ action: 'reopen', ids: [date.id] }) },
          ]} danger={canManage ? [{ label: 'Hapus', icon: Trash2, hidden: date.orders > 0, onSelect: () => setRemoving(date) }] : []} />} />
        : <Calendar event={event} dates={dates} />}
    </>}

    {ruleOpen && <RuleSheet key={ruleKey} event={event} open onOpenChange={setRuleOpen} />}
    {dateDialog && <DateDialog event={event} date={dateDialog === 'new' ? null : dateDialog} onClose={() => setDateDialog(null)} />}
    {bulk && <BulkDialog event={event} action={bulk} dates={chosen} onClose={(done) => { setBulk(null); if (done) setSelected(new Set()) }} />}
    {closing?.action === 'cancel' && <CancelDatesDialog event={event} ids={closing.ids} onClose={(done) => { setClosing(null); if (done) setSelected(new Set()) }} />}
    {closing?.action === 'reopen' && <ReopenDatesDialog event={event} ids={closing.ids} onClose={(done) => { setClosing(null); if (done) setSelected(new Set()) }} />}
    <ConfirmDialog open={removing !== null} onOpenChange={(o) => { if (!o) setRemoving(null) }} destructive confirmLabel="Hapus"
      title="Hapus tanggal ini?" description={removing ? `${formatDay(removing.starts_at, event.timezone)}, ${formatTime(removing.starts_at, event.timezone)}. Tindakan ini tidak bisa dibatalkan.` : ''}
      onConfirm={async () => { if (removing) { await request(`/api/admin/acara/${event.id}/jadwal/${removing.id}`, 'DELETE'); toast.success('Tanggal dihapus.') } }} />
  </div>
}

function DateList({ event, dates, selected, toggle, canManage, actions }: {
  event: EventDetail; dates: ScheduleDate[]; selected: Set<number>; toggle: (ids: number[], on: boolean) => void; canManage: boolean; actions: (date: ScheduleDate) => ReactNode
}) {
  const groups = new Map<string, ScheduleDate[]>()
  for (const date of dates) { const key = formatMonth(date.starts_at, event.timezone); groups.set(key, [...(groups.get(key) ?? []), date]) }
  const todayKey = fromUtc(new Date().toISOString(), event.timezone).day
  const tomorrowKey = fromUtc(new Date(Date.now() + 86_400_000).toISOString(), event.timezone).day
  if (dates.length === 0) return <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">Tidak ada jadwal mendatang.</p>

  return <div className="space-y-4">{[...groups].map(([month, list]) => {
    const ids = list.map((d) => d.id)
    const all = ids.every((id) => selected.has(id))
    return <section key={month} className="rounded-xl border bg-card">
      <header className="flex items-center gap-3 border-b px-4 py-2.5">
        {canManage && <Checkbox aria-label={`Pilih semua di ${month}`} checked={all} onCheckedChange={(v) => toggle(ids, v === true)} />}
        <h3 className="text-sm font-semibold capitalize">{month}</h3>
        <span className="text-xs text-muted-foreground">{list.length} jadwal</span>
      </header>
      <ul className="divide-y">{list.map((date) => {
        const day = fromUtc(date.starts_at, event.timezone).day
        const relative = day === todayKey ? 'Hari ini' : day === tomorrowKey ? 'Besok' : null
        return <li key={date.id} className={cn('flex items-center gap-3 px-4 py-3', date.status === 'cancelled' && 'opacity-60')}>
          {canManage && <Checkbox aria-label={`Pilih ${formatDay(date.starts_at, event.timezone)}`} checked={selected.has(date.id)} onCheckedChange={(v) => toggle([date.id], v === true)} />}
          <div className="w-28 shrink-0"><p className="text-sm font-medium">{formatShortDay(date.starts_at, event.timezone)}</p>{relative && <p className="text-xs text-primary">{relative}</p>}</div>
          <div className="min-w-0 flex-1">
            <Link to={`/app/acara/${event.id}/jadwal/${date.id}`} className="text-sm hover:underline">{formatTime(date.starts_at, event.timezone)}–{formatTime(date.ends_at, event.timezone)} {TIMEZONES[event.timezone].label}{date.label && <span className="text-muted-foreground"> · {date.label}</span>}</Link>
            <p className="text-xs text-muted-foreground">{date.sold} terjual{date.capacity !== null ? ` · kapasitas ${date.capacity}` : ''}{date.customized ? ' · diubah manual' : ''}</p>
          </div>
          {date.status === 'cancelled' ? <Badge variant="secondary">Dibatalkan</Badge> : date.capacity !== null && date.sold >= date.capacity ? <Badge variant="secondary">Habis</Badge> : null}
          {actions(date)}
        </li>
      })}</ul>
    </section>
  })}</div>
}

const WEEK = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min']

/** A month grid; each day lists its sessions, which open the date's page. */
function Calendar({ event, dates }: { event: EventDetail; dates: ScheduleDate[] }) {
  const first = dates.find((d) => Date.parse(d.ends_at) >= Date.now()) ?? dates[0]!
  const [month, setMonth] = useState(() => fromUtc(first.starts_at, event.timezone).day.slice(0, 7))
  const [year, monthIndex] = month.split('-').map(Number) as [number, number]
  const days = new Date(Date.UTC(year, monthIndex, 0)).getUTCDate()
  const offset = (new Date(Date.UTC(year, monthIndex - 1, 1)).getUTCDay() + 6) % 7
  const byDay = new Map<string, ScheduleDate[]>()
  for (const date of dates) { const day = fromUtc(date.starts_at, event.timezone).day; byDay.set(day, [...(byDay.get(day) ?? []), date]) }
  const shift = (by: number) => { const d = new Date(Date.UTC(year, monthIndex - 1 + by, 1)); setMonth(d.toISOString().slice(0, 7)) }
  const label = new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(year, monthIndex - 1, 1)))

  return <div className="rounded-xl border bg-card p-4">
    <div className="mb-3 flex items-center justify-between">
      <Button variant="ghost" size="icon" aria-label="Bulan sebelumnya" onClick={() => shift(-1)}><ChevronLeft /></Button>
      <p className="font-semibold capitalize">{label}</p>
      <Button variant="ghost" size="icon" aria-label="Bulan berikutnya" onClick={() => shift(1)}><ChevronRight /></Button>
    </div>
    <div className="grid grid-cols-7 gap-1 text-center text-xs text-muted-foreground">{WEEK.map((d) => <div key={d} className="py-1">{d}</div>)}</div>
    <div className="grid grid-cols-7 gap-1">
      {Array.from({ length: offset }, (_, i) => <div key={`pad-${i}`} />)}
      {Array.from({ length: days }, (_, i) => {
        const day = `${month}-${String(i + 1).padStart(2, '0')}`
        const list = byDay.get(day) ?? []
        return <div key={day} className={cn('min-h-20 rounded-md border p-1 text-left', list.length === 0 && 'border-transparent bg-muted/30')}>
          <p className="text-xs text-muted-foreground">{i + 1}</p>
          <div className="space-y-0.5">{list.slice(0, 3).map((date) => <Link key={date.id} to={`/app/acara/${event.id}/jadwal/${date.id}`}
            className={cn('block truncate rounded px-1 py-0.5 text-xs', date.status === 'cancelled' ? 'bg-muted text-muted-foreground line-through' : 'bg-primary/15 text-foreground hover:bg-primary/25')}>
            {formatTime(date.starts_at, event.timezone)}{date.label ? ` ${date.label}` : ''}
          </Link>)}{list.length > 3 && <p className="px-1 text-xs text-muted-foreground">+{list.length - 3} lagi</p>}</div>
        </div>
      })}
    </div>
  </div>
}

/** Adds one date, or edits one (which marks it as changed by hand). */
export function DateDialog({ event, date, onClose }: { event: EventDetail; date: ScheduleDate | null; onClose: () => void }) {
  const [starts, setStarts] = useState(date ? toLocalInput(date.starts_at, event.timezone) : '')
  const [ends, setEnds] = useState(date ? toLocalInput(date.ends_at, event.timezone) : '')
  const [label, setLabel] = useState(date?.label ?? '')
  const [capacity, setCapacity] = useState<number | null>(date?.capacity ?? event.recurrence?.default_capacity ?? null)
  const [busy, setBusy] = useState(false)
  const { run, dialog, asking } = useMove(event)
  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    await run(date ? [date.id] : [], date ? [{ from: date, to: timesOf(starts, ends, event.timezone) }] : [], async (move) => {
      await request(date ? `/api/admin/acara/${event.id}/jadwal/${date.id}` : `/api/admin/acara/${event.id}/jadwal`, date ? 'PUT' : 'POST', { starts_at: starts, ends_at: ends || null, label: label || null, capacity, ...(move && { move }) })
      toast.success(date ? 'Tanggal disimpan.' : 'Tanggal ditambahkan.'); onClose()
    })
    setBusy(false)
  }
  if (asking) return dialog
  return <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose() }}>
    <DialogContent>
      <form onSubmit={submit} className="space-y-4">
        <DialogHeader>
          <DialogTitle>{date ? 'Ubah tanggal' : 'Tambah tanggal'}</DialogTitle>
          <DialogDescription>{date ? 'Tanggal yang diubah manual tidak ikut berubah saat jadwal berulang disimpan ulang.' : 'Tanggal tambahan di luar aturan jadwal berulang.'} Waktu dalam {TIMEZONES[event.timezone].label}.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-2"><Label htmlFor="date-start">Mulai</Label><Input id="date-start" type="datetime-local" required value={starts} onChange={(e) => setStarts(e.target.value)} /></div>
          <div className="space-y-2"><Label htmlFor="date-end">Selesai</Label><Input id="date-end" type="datetime-local" value={ends} onChange={(e) => setEnds(e.target.value)} /></div>
        </div>
        <div className="space-y-2"><Label htmlFor="date-label">Label</Label><Input id="date-label" maxLength={60} placeholder="Mis. Sesi pagi" value={label} onChange={(e) => setLabel(e.target.value)} /></div>
        <div className="space-y-2"><Label htmlFor="date-capacity">Kapasitas</Label><CountInput id="date-capacity" placeholder="Tanpa batas" value={capacity} onChange={setCapacity} /></div>
        <DialogFooter><Button type="button" variant="outline" disabled={busy} onClick={onClose}>Batal</Button><Button type="submit" disabled={busy}>Simpan</Button></DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}

type EditAction = Exclude<BulkDateAction['action'], 'cancel' | 'reopen'>
const BULK_TITLES: Record<EditAction, string> = { capacity: 'Ubah kapasitas', shift: 'Geser waktu', duration: 'Ubah durasi' }

function BulkDialog({ event, action, dates, onClose }: { event: EventDetail; action: EditAction; dates: ScheduleDate[]; onClose: (done: boolean) => void }) {
  const [capacity, setCapacity] = useState<number | null>(null)
  const [minutes, setMinutes] = useState<number | null>(60)
  const [direction, setDirection] = useState<'later' | 'earlier'>('later')
  const [busy, setBusy] = useState(false)
  const { run, dialog, asking } = useMove(event)
  async function submit(e: FormEvent) {
    e.preventDefault()
    const by = action === 'shift' ? (minutes ?? 0) * (direction === 'later' ? 1 : -1) : minutes ?? 0
    const change: BulkDateAction = action === 'capacity' ? { action, capacity } : { action, minutes: by }
    const later = (instant: string) => new Date(Date.parse(instant) + by * 60_000).toISOString()
    const moves = action === 'capacity' ? [] : dates.map((date) => ({ from: date, to: action === 'shift' ? { starts_at: later(date.starts_at), ends_at: later(date.ends_at) } : { starts_at: date.starts_at, ends_at: later(date.starts_at) } }))
    const ids = dates.map((date) => date.id)
    setBusy(true)
    await run(ids, moves, async (move) => {
      const { updated } = await request<{ updated: number }>(`/api/admin/acara/${event.id}/jadwal/massal`, 'POST', { ids, change: move ? { ...change, move } : change })
      toast.success(`${updated} tanggal diperbarui.`); onClose(true)
    })
    setBusy(false)
  }
  if (asking) return dialog
  return <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose(false) }}>
    <DialogContent>
      <form onSubmit={submit} className="space-y-4">
        <DialogHeader>
          <DialogTitle>{BULK_TITLES[action]}</DialogTitle>
          <DialogDescription>Berlaku untuk {dates.length} tanggal yang dipilih.</DialogDescription>
        </DialogHeader>
        {action === 'capacity' && <div className="space-y-2"><Label htmlFor="bulk-capacity">Kapasitas baru</Label><CountInput id="bulk-capacity" placeholder="Tanpa batas" value={capacity} onChange={setCapacity} /></div>}
        {action === 'shift' && <div className="flex items-center gap-2">
          <CountInput aria-label="Menit" className="w-24" value={minutes} onChange={setMinutes} /><span className="text-sm">menit</span>
          <Select value={direction} onValueChange={(v) => setDirection(v as typeof direction)}><SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="later">lebih lambat</SelectItem><SelectItem value="earlier">lebih awal</SelectItem></SelectContent></Select>
        </div>}
        {action === 'duration' && <div className="flex items-center gap-2"><CountInput aria-label="Durasi" className="w-24" value={minutes} onChange={setMinutes} /><span className="text-sm">menit sejak mulai</span></div>}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={() => onClose(false)}>Batal</Button>
          <Button type="submit" disabled={busy || (action !== 'capacity' && !minutes)}>Terapkan</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}
