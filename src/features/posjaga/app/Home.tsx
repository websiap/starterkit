/** @jsxImportSource react */
// The officer's first page: start a shift, or the running one in three steps (check the post, record, close).
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { toast } from './toast'
import { Check, ClipboardCheck, Clock, LogIn, LogOut, MapPin, Route, Send, SquarePen, TriangleAlert, type LucideIcon } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { DetailDrawer } from '@/ui/DetailDrawer'
import { cn } from '@/ui/utils'
import { CONDITIONS, INCIDENT_STATUS, activityLabel, slotAt, type Activity, type Guest, type Shift, type Slot } from '../contract'
import { position } from './device'
import { clock, dueAt, duration, localDate, longDate, now, when } from './format'
import { ArrivalForm, ExitForm, GuestDetail, guestLine, type ExitFields } from './guest-forms'
import { IncidentDetail, IncidentForm, IncidentRow, type UpdateFields } from './incident-forms'
import { newFile, newOp, write } from './live'
import { FormError, Row, Rows, SectionTitle, message } from './parts'
import type { Picked } from './photos'
import type { View } from './queue'
import { ActivityForm, ConditionForm, saveConditions } from './section-forms'
import { SyncStatus } from './Sync'
import { useOfficer } from './use-officer'

/** Re-renders with the time, for clocks and "menit lalu". */
function useClock(every = 1000) {
  const [time, setTime] = useState(() => new Date())
  useEffect(() => { const timer = setInterval(() => setTime(new Date()), every); return () => clearInterval(timer) }, [every])
  return time
}

export default function Home() {
  const officer = useOfficer()
  const { view, ready } = officer
  return <div className="mx-auto w-full max-w-2xl space-y-6">
    <SyncStatus live={officer} />
    {!ready ? <div className="space-y-3"><Skeleton className="h-9 w-48" /><Skeleton className="h-40 w-full" /></div>
      : !view ? <p className="rounded-xl border p-6 text-center text-sm text-muted-foreground">{officer.outcome && !officer.sending ? 'Data belum pernah dimuat di HP ini. Sambungkan internet, lalu tekan Kirim sekarang atau muat ulang.' : 'Memuat jadwal dan data shift…'}</p>
      : <>
        {view.closing.map((shift) => <Closing key={shift.id} shift={shift} refused={officer.refused > 0} />)}
        {view.shift ? <Running view={view} shift={view.shift} name={officer.name} /> : <Start view={view} name={officer.name} />}
      </>}
  </div>
}

const Closing = ({ shift, refused }: { shift: Shift; refused: boolean }) => <section className="flex gap-3 rounded-xl border p-4">
  <Clock className="mt-0.5 size-5 shrink-0 text-warning" />
  <div><h2 className="font-semibold">Laporan shift {shift.slot_name} belum terkirim</h2><p className="text-sm text-muted-foreground">{refused ? 'Selesaikan dulu catatan di bagian Perlu diperiksa.' : 'Sudah tersimpan di HP dan terkirim sendiri begitu ada sinyal. Buka aplikasi ini saat sudah ada sinyal.'}</p></div>
</section>

function Start({ view, name }: { view: View; name: string }) {
  const time = useClock()
  const [picked, setPicked] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const current = slotAt(view.schedule, time)
  const chosen = view.schedule.find((slot) => slot.id === picked) ?? current
  async function start(slot: Slot) {
    setBusy(true)
    setError('')
    try {
      const started_at = now()
      await write(newOp('shift.start', { id: crypto.randomUUID(), slot, started_at, ...await position() }))
      toast.success(`Shift ${slot.name} dimulai`)
    } catch (reason) { setError(message(reason)) }
    setBusy(false)
  }
  return <section className="space-y-6" aria-labelledby="start">
    <div><h1 id="start" className="text-2xl font-semibold tracking-tight">Mulai shift</h1><p className="text-sm text-muted-foreground">{[name, view.institution].filter(Boolean).join(', ')}</p></div>
    <div><p className="text-4xl font-semibold tabular-nums">{clock(time)}</p><p className="text-sm text-muted-foreground">{longDate(time.getTime() / 1000)}</p></div>
    <FormError>{error}</FormError>
    <div role="radiogroup" aria-label="Pilih shift" className="space-y-2">
      {view.schedule.map((slot) => <button key={slot.id} type="button" role="radio" aria-checked={slot.id === chosen?.id} disabled={busy} onClick={() => setPicked(slot.id)}
        className="group flex min-h-14 w-full items-center gap-3 rounded-xl border px-4 text-left aria-checked:border-primary aria-checked:bg-accent">
        <span className="flex-1"><span className="block font-medium">{slot.name}</span><span className="text-sm text-muted-foreground tabular-nums">{slot.starts} sampai {slot.ends}{slot.id === current?.id && ', jadwal saat ini'}</span></span>
        <Check className="size-5 text-primary opacity-0 group-aria-checked:opacity-100" />
      </button>)}
    </div>
    <div className="space-y-3">
      <Button className="h-12 w-full text-base" disabled={busy || !chosen} onClick={() => chosen && void start(chosen)}>{busy ? 'Memulai…' : `Mulai shift ${chosen?.name ?? ''}`}</Button>
      <p className="flex gap-2 text-sm text-muted-foreground"><MapPin className="mt-0.5 size-4 shrink-0" />HP akan meminta izin lokasi, untuk menandai tempat laporan dibuat. Shift tetap bisa dimulai tanpa lokasi.</p>
    </div>
  </section>
}

const activityTime = (activity: Activity) => Math.floor(new Date(`${activity.date}T${activity.time}`).getTime() / 1000)
type Open = { kind: 'condition' | 'activity' | 'arrival' | 'pick' | 'incident' } | { kind: 'edit'; activity: Activity } | { kind: 'exit' | 'guest'; id: string } | { kind: 'incident-detail'; id: string } | null

/** The writes of a running shift that both this page and the guests page make. */
export const exitOf = (shiftId: string, guest: Guest) => (exit: ExitFields) => write(newOp('guest.exit', { id: crypto.randomUUID(), visit_id: guest.id, shift_id: shiftId, ...exit }))
export const overnightOf = (shiftId: string) => (guest: Guest, overnight: boolean) => write(newOp('guest.overnight', { id: crypto.randomUUID(), visit_id: guest.id, shift_id: shiftId, overnight, changed_at: now() }))

function Running({ view, shift, name }: { view: View; shift: Shift; name: string }) {
  const time = useClock(30_000)
  const [open, setOpen] = useState<Open>(null)
  const [error, setError] = useState('')
  const close = () => setOpen(null)
  const { a, b } = shift.data
  const activities = b ?? []
  const inside = view.guests.filter((guest) => guest.remaining > 0)
  const people = inside.reduce((sum, guest) => sum + guest.remaining, 0)
  const unfinished = view.incidents.filter((incident) => incident.status !== 'closed')
  const problems = a ? CONDITIONS.filter(({ key }) => a[key] === 1) : []
  const last = activities.length ? Math.max(...activities.map(activityTime)) : null
  const left = dueAt(shift) - time.getTime() / 1000
  const guest = open && (open.kind === 'guest' || open.kind === 'exit') ? view.guests.find((item) => item.id === open.id) ?? null : null
  const incident = open?.kind === 'incident-detail' ? view.incidents.find((item) => item.id === open.id) ?? null : null

  const tiles: { label: string; icon: LucideIcon; hint: string; open: () => void }[] = [
    { label: 'Patroli', icon: Route, hint: last ? `Terakhir ${duration(time.getTime() / 1000 - last)} lalu` : 'Belum ada patroli', open: () => setOpen({ kind: 'activity' }) },
    { label: 'Kejadian', icon: TriangleAlert, hint: 'Kehilangan, keributan', open: () => setOpen({ kind: 'incident' }) },
    { label: 'Tamu masuk', icon: LogIn, hint: 'Wali santri, pihak luar', open: () => setOpen({ kind: 'arrival' }) },
    { label: 'Tamu keluar', icon: LogOut, hint: people ? `${people} orang di dalam` : 'Tidak ada tamu', open: () => inside.length ? setOpen(inside.length === 1 ? { kind: 'exit', id: inside[0]!.id } : { kind: 'pick' }) : toast.info('Tidak ada tamu yang masih di dalam.') },
  ]
  const timeline = [
    ...activities.map((activity) => ({ key: activity.id, at: activityTime(activity), icon: Route, warn: activity.result === 'finding', title: activityLabel(activity.key), detail: activity.result === 'finding' ? `Temuan: ${activity.note}` : activity.note || 'Aman', open: (): Open => ({ kind: 'edit', activity }) })),
    ...view.incidents.filter((item) => item.shift_id === shift.id).map((item) => ({ key: item.id, at: item.occurred_at, icon: TriangleAlert, warn: true, title: item.description, detail: item.place, open: (): Open => ({ kind: 'incident-detail', id: item.id }) })),
    ...view.incidents.flatMap((item) => item.updates.filter((update) => update.shift_id === shift.id).map((update) => ({ key: update.id, at: update.changed_at, icon: SquarePen, warn: false, title: `${INCIDENT_STATUS[update.status]}: ${item.place}`, detail: update.note || item.description, open: (): Open => ({ kind: 'incident-detail', id: item.id }) }))),
    ...view.guests.filter((item) => item.shift_id === shift.id).map((item) => ({ key: item.id, at: item.arrived_at, icon: LogIn, warn: false, title: `Masuk: ${item.name}`, detail: `${item.people} orang${item.overnight ? ', menginap' : ''}`, open: (): Open => ({ kind: 'guest', id: item.id }) })),
    ...view.guests.flatMap((item) => item.exits.filter((exit) => exit.shift_id === shift.id).map((exit) => ({ key: exit.id, at: exit.exited_at, icon: LogOut, warn: false, title: `Keluar: ${item.name}`, detail: `${exit.people} orang`, open: (): Open => ({ kind: 'guest', id: item.id }) }))),
  ].sort((x, y) => y.at - x.at)

  return <>
    <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
      <div><h1 className="text-2xl font-semibold tracking-tight">Shift {shift.slot_name}</h1><p className="text-sm text-muted-foreground">{name}, mulai {when(shift.started_at)}</p></div>
      <p className={cn('text-sm tabular-nums', left < 0 ? 'font-medium text-warning' : 'text-muted-foreground')}>{left < 0 ? `Lewat ${duration(-left)} dari jam ${shift.ends}` : `Selesai ${shift.ends}, ${duration(left)} lagi`}</p>
    </div>
    <FormError>{error}</FormError>

    {!a ? <section className="space-y-4 rounded-xl border border-primary p-4" aria-labelledby="check">
      <div><h2 id="check" className="text-lg font-semibold">Cek kondisi pos dulu</h2><p className="text-sm text-muted-foreground">Lihat gerbang, pagar, lampu, dan alat jaga. Semuanya baik?</p></div>
      <div className="grid grid-cols-2 gap-2">
        <Button className="h-12" onClick={() => void saveConditions(shift.id).then(() => toast.success('Kondisi pos: semua baik'), (reason) => setError(message(reason)))}><Check />Semua baik</Button>
        <Button className="h-12" variant="outline" onClick={() => setOpen({ kind: 'condition' })}>Ada masalah</Button>
      </div>
    </section> : <button type="button" onClick={() => setOpen({ kind: 'condition' })} className="flex min-h-12 w-full items-center gap-3 rounded-xl border px-4 py-2 text-left hover:bg-muted/50">
      <ClipboardCheck className={cn('size-5 shrink-0', problems.length ? 'text-warning' : 'text-success')} />
      <span className="min-w-0 flex-1"><span className="block text-sm font-medium">Kondisi pos</span><span className="block truncate text-sm text-muted-foreground">{problems.length ? problems.map(({ label, choices }) => `${label}: ${choices[1].toLowerCase()}`).join(', ') : 'Semua baik'}</span></span>
      <span className="text-sm font-medium text-primary">Ubah</span>
    </button>}

    <section className="space-y-2" aria-labelledby="record"><SectionTitle id="record">Catat saat terjadi</SectionTitle>
      <div className="grid grid-cols-2 gap-2">{tiles.map((tile) => <button key={tile.label} type="button" onClick={tile.open} className="flex min-h-24 flex-col justify-between rounded-xl border bg-card p-3 text-left hover:bg-muted/50 active:bg-muted">
        <tile.icon className="size-6 text-primary" /><span><span className="block font-medium">{tile.label}</span><span className="block text-xs text-muted-foreground">{tile.hint}</span></span>
      </button>)}</div>
    </section>

    {unfinished.length > 0 && <section className="space-y-2"><SectionTitle>Kejadian belum selesai ({unfinished.length})</SectionTitle>
      <Rows>{unfinished.map((item) => <IncidentRow key={item.id} incident={item} onOpen={() => setOpen({ kind: 'incident-detail', id: item.id })} />)}</Rows></section>}

    <section className="space-y-2"><SectionTitle>Catatan shift ini ({timeline.length})</SectionTitle>
      {timeline.length === 0 ? <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">Belum ada catatan. Tekan tombol di atas setiap kali selesai keliling atau ada tamu.</p>
        : <Rows>{timeline.map((item) => <Row key={item.key} title={item.title} detail={item.detail} onOpen={() => setOpen(item.open())}
          icon={<item.icon className={cn('size-5 shrink-0', item.warn ? 'text-warning' : 'text-muted-foreground')} />} aside={<time className="shrink-0 text-sm text-muted-foreground tabular-nums">{localDate(new Date(item.at * 1000)) === localDate(time) ? clock(new Date(item.at * 1000)) : when(item.at)}</time>} />)}</Rows>}
    </section>

    <div className="space-y-2"><Button asChild className="h-12 w-full text-base"><Link to="/app/close"><Send />Tutup shift dan kirim laporan</Link></Button><p className="text-center text-sm text-muted-foreground">Tekan di akhir jaga, jam {shift.ends}.</p></div>

    {open?.kind === 'condition' && <ConditionForm shiftId={shift.id} value={a} onClose={close} />}
    {open?.kind === 'activity' && <ActivityForm shiftId={shift.id} activities={activities} onClose={close} />}
    {open?.kind === 'edit' && <ActivityForm shiftId={shift.id} activities={activities} entry={open.activity} onClose={close} />}
    {open?.kind === 'arrival' && <ArrivalForm shiftId={shift.id} onClose={close} />}
    {open?.kind === 'incident' && <IncidentForm shift={shift} incidents={view.incidents} onClose={close} />}
    {open?.kind === 'exit' && guest && <ExitForm guest={guest} save={exitOf(shift.id, guest)} onClose={close} />}
    <DetailDrawer open={open?.kind === 'pick'} onOpenChange={close} title="Siapa yang keluar?"><Rows>{inside.map((item) => <Row key={item.id} title={item.name} detail={guestLine(item)} onOpen={() => setOpen({ kind: 'exit', id: item.id })} />)}</Rows></DetailDrawer>
    <GuestDetail guest={open?.kind === 'guest' ? guest : null} onClose={close} onExit={(item) => setOpen({ kind: 'exit', id: item.id })} setOvernight={overnightOf(shift.id)} />
    <IncidentDetail incident={incident} onClose={close} save={saveUpdate(shift.id)} withPhotos />
  </>
}

const saveUpdate = (shiftId: string) => (incident: { id: string }, update: UpdateFields, photos: Picked[]) => {
  const id = crypto.randomUUID()
  return write(newOp('incident.update', { id, incident_id: incident.id, shift_id: shiftId, ...update, changed_at: now() }),
    photos.map((photo) => newFile({ kind: 'photo', shift_id: shiftId, owner_type: 'incident_update', owner_id: id }, photo.blob, photo.thumb)))
}
