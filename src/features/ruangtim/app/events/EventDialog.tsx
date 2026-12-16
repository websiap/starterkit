/** @jsxImportSource react */
// Create or edit an event (SPEC "Jadwal"): room, title, start and end (or all day), repeat (daily, weekly on days,
// monthly; until a day or a number of times), reminder, participants (the room by default), a meeting link or place,
// notes, and the secret switch. Loaded lazily with the editor.
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Lock } from 'lucide-react'
import { toast } from 'sonner'
import { useCreateRequest } from '../Creates'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Switch } from '@/ui/components/switch'
import type { Me } from '../../contract'
import { REMINDER_LABELS, REMINDER_MINUTES, SCHEDULE_LIMITS, type EventDetail } from '../../contract-schedule'
import type { EventRepeat, Weekday } from '../../recurrence'
import { DayToggles } from './DayToggles'
import type { RichDoc } from '../../richtext'
import { Avatars } from '../board/CardTile'
import { addDays, dayKey, dayStart, fromInputValue, toInputValue, weekday } from '../format'
import { PeoplePicker } from '../pickers'
import { roomsFor } from '../QuickCreate'
import { RichEditor } from '../RichText'
import { act, useRoom } from '../tasks'
import { eventHref } from '../schedule'
import { useAppNavigate } from '../nav'
import { DatePicker } from '../DatePicker'

type Freq = EventRepeat['freq']
type Ends = 'never' | 'until' | 'count'

export default function EventDialog({ me, open, onOpenChange, roomId: preferredRoom, event, day }: {
  me: Me
  open: boolean
  onOpenChange: (open: boolean) => void
  roomId?: number
  /** Editing an event. */
  event?: EventDetail
  /** A day picked on the calendar (`YYYY-MM-DD`). */
  day?: string
}) {
  const navigate = useAppNavigate()
  const timeZone = me.company.timeZone
  const rooms = roomsFor(me)
  const initialRoom = event?.roomId ?? (preferredRoom && rooms.some(room => room.id === preferredRoom) ? preferredRoom : rooms[0]?.id ?? 0)
  const [roomId, setRoomId] = useState(initialRoom)
  const [title, setTitle] = useState('')
  const [allDay, setAllDay] = useState(false)
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [freq, setFreq] = useState<Freq>('none')
  const [days, setDays] = useState<Weekday[]>([])
  const [ends, setEnds] = useState<Ends>('never')
  const [until, setUntil] = useState('')
  const [count, setCount] = useState('10')
  const [reminder, setReminder] = useState('30')
  const [everyone, setEveryone] = useState(true)
  const [participants, setParticipants] = useState<number[]>([])
  const [location, setLocation] = useState('')
  const [notes, setNotes] = useState<RichDoc | null>(null)
  const [secret, setSecret] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const submitting = useRef(false)
  const schedule = useCreateRequest()
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const [editorKey, setEditorKey] = useState(0)
  const { data: room } = useRoom(open ? roomId : 0)
  const people = useMemo(() => room?.members.map(member => ({ id: member.id, fullName: member.fullName })) ?? [], [room])

  useEffect(() => {
    if (!open || submitting.current || failed) return
    setRoomId(initialRoom)
    if (event) {
      setTitle(event.title); setAllDay(event.allDay); setLocation(event.location); setNotes(event.notes)
      setStart(event.allDay ? dayKey(event.startsAt, timeZone) : toInputValue(event.startsAt, timeZone))
      setEnd(event.allDay ? dayKey(event.endsAt - 1, timeZone) : toInputValue(event.endsAt, timeZone))
      setFreq(event.repeat.freq)
      if (event.repeat.freq !== 'none') {
        setDays(event.repeat.freq === 'weekly' ? event.repeat.days ?? [] : [])
        setEnds(event.repeat.until ? 'until' : event.repeat.count ? 'count' : 'never'); setUntil(event.repeat.until ?? ''); setCount(String(event.repeat.count ?? 10))
      } else { setDays([]); setEnds('never') }
      setReminder(event.reminderMinutes ? String(event.reminderMinutes) : 'none')
      setEveryone(false); setParticipants(event.participants.map(person => person.id)); setSecret(event.secret)
    } else {
      // The picked day (or the next full hour), one hour long.
      const now = Date.now()
      const base = day ? dayStart(day, timeZone) + 9 * 3_600_000 : Math.ceil(now / 3_600_000) * 3_600_000
      setTitle(''); setAllDay(false); setStart(toInputValue(base, timeZone)); setEnd(toInputValue(base + 3_600_000, timeZone))
      setFreq('none'); setDays([]); setEnds('never'); setUntil(''); setCount('10'); setReminder('30')
      setEveryone(true); setParticipants([]); setLocation(''); setNotes(null); setSecret(false)
    }
    setEditorKey(key => key + 1)
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  /** Switching to all day keeps the dates; back to timed, 09.00–10.00. */
  function toggleAllDay(on: boolean) {
    setAllDay(on)
    const startDay = start.slice(0, 10)
    const endDay = end.slice(0, 10) || startDay
    if (on) { setStart(startDay); setEnd(endDay) } else { setStart(`${startDay}T09:00`); setEnd(`${endDay}T10:00`) }
  }

  function timing(): { startsAt: number; endsAt: number } | null {
    if (allDay) {
      const first = fromInputValue(start.slice(0, 10), timeZone, 0)
      const last = fromInputValue(end.slice(0, 10) || start.slice(0, 10), timeZone, 0)
      if (first === null || last === null || last < first) return null
      return { startsAt: dayStart(start.slice(0, 10), timeZone), endsAt: dayStart(addDays(end.slice(0, 10) || start.slice(0, 10), 1), timeZone) }
    }
    const startsAt = fromInputValue(start, timeZone)
    const endsAt = end ? fromInputValue(end, timeZone) : startsAt
    return startsAt !== null && endsAt !== null && endsAt >= startsAt ? { startsAt, endsAt } : null
  }

  function repeatValue(startsAt: number): EventRepeat | null {
    if (freq === 'none') return { freq: 'none' }
    const limit = ends === 'until' ? { until: until || null, count: null } : ends === 'count' ? { until: null, count: Number(count) } : { until: null, count: null }
    if (ends === 'until' && !until) return null
    if (ends === 'count' && !(Number.isInteger(limit.count) && limit.count! >= 1 && limit.count! <= SCHEDULE_LIMITS.repeatCount)) return null
    if (freq === 'weekly') return { freq, days: days.length ? days : [weekday(dayKey(startsAt, timeZone)) as Weekday], ...limit }
    return { freq, ...limit }
  }

  async function submit(form: FormEvent) {
    form.preventDefault()
    if (submitting.current || !title.trim() || !roomId) return
    const times = timing()
    if (!times) { toast.error('Waktu selesai harus setelah waktu mulai.'); return }
    const repeat = repeatValue(times.startsAt)
    if (!repeat) { toast.error('Lengkapi kapan pengulangan berakhir.'); return }
    if (!everyone && !participants.length) { toast.error('Pilih paling sedikit satu peserta.'); return }
    const body = {
      title, ...times, allDay, repeat, reminderMinutes: reminder === 'none' ? null : Number(reminder), location, notes: notes ?? { type: 'doc', content: [] },
    }
    const origin = window.location.href
    submitting.current = true
    setFailed(false)
    setBusy(true)
    if (event) {
      const ok = await act(`/api/ruangtim/events/${event.id}`, 'PATCH', { ...body, participantIds: everyone ? people.map(person => person.id) : participants })
      submitting.current = false
      if (!mounted.current) return
      setBusy(false)
      setFailed(!ok)
      if (window.location.href !== origin) return
      if (ok) { toast.success('Jadwal disimpan.'); onOpenChange(false) }
      return
    }
    const created = await schedule('/api/ruangtim/events', { ...body, roomId, participantIds: everyone ? null : participants, secret })
    submitting.current = false
    if (!mounted.current) return
    setBusy(false)
    setFailed(!created)
    if (!created || window.location.href !== origin) return
    onOpenChange(false)
    toast.success('Jadwal dibuat. Peserta mendapat undangan.', { action: { label: 'Buka', onClick: () => navigate(eventHref(roomId, created.id)) } })
  }

  const startDay = start.slice(0, 10)
  return <Dialog open={open} onOpenChange={next => { if (!submitting.current) onOpenChange(next) }}>
    <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>{event ? 'Ubah jadwal' : 'Buat jadwal'}</DialogTitle>
        <DialogDescription>Peserta mendapat undangan dan pengingat sebelum acara dimulai.</DialogDescription>
      </DialogHeader>
      <form id="event-form" onSubmit={submit} aria-busy={busy}>
        <fieldset disabled={busy} inert={busy} className="space-y-4">
        {!event && <div className="space-y-1.5"><Label htmlFor="event-room">Ruang</Label>
          <Select value={String(roomId)} onValueChange={value => { setRoomId(Number(value)); setParticipants([]) }}>
            <SelectTrigger id="event-room" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>{rooms.map(option => <SelectItem key={option.id} value={String(option.id)}>{option.name}</SelectItem>)}</SelectContent>
          </Select>
        </div>}
        <div className="space-y-1.5"><Label htmlFor="event-title">Judul</Label>
          <Input id="event-title" value={title} onChange={change => setTitle(change.target.value)} maxLength={SCHEDULE_LIMITS.eventTitle} required autoFocus placeholder="Rapat mingguan" />
        </div>
        <div className="space-y-3 rounded-lg border p-3">
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="event-allday" className="font-normal">Sepanjang hari</Label>
            <Switch id="event-allday" checked={allDay} onCheckedChange={toggleAllDay} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5"><Label>Mulai</Label>
              <div><DatePicker value={start} withTime={!allDay} clearable={false} timeZone={timeZone} label="Mulai" onChange={value => {
                // Keep the length when the start moves.
                const before = timing()
                setStart(value)
                if (before && !allDay) { const moved = fromInputValue(value, timeZone); if (moved !== null) setEnd(toInputValue(moved + (before.endsAt - before.startsAt), timeZone)) }
                if (allDay && end < value) setEnd(value)
              }} /></div>
            </div>
            <div className="space-y-1.5"><Label>Selesai</Label>
              <div><DatePicker value={end} withTime={!allDay} clearable={false} timeZone={timeZone} label="Selesai" min={allDay ? start : start.slice(0, 10)} onChange={setEnd} /></div>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5"><Label htmlFor="event-repeat">Ulangi</Label>
              <Select value={freq} onValueChange={value => setFreq(value as Freq)}>
                <SelectTrigger id="event-repeat" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Tidak berulang</SelectItem>
                  <SelectItem value="daily">Setiap hari</SelectItem>
                  <SelectItem value="weekly">Setiap minggu</SelectItem>
                  <SelectItem value="monthly">Setiap bulan (tanggal {startDay ? Number(startDay.slice(8, 10)) : '…'})</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {freq !== 'none' && <div className="space-y-1.5"><Label htmlFor="event-ends">Berakhir</Label>
              <Select value={ends} onValueChange={value => setEnds(value as Ends)}>
                <SelectTrigger id="event-ends" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="never">Tidak pernah</SelectItem>
                  <SelectItem value="until">Pada tanggal</SelectItem>
                  <SelectItem value="count">Setelah beberapa kali</SelectItem>
                </SelectContent>
              </Select>
            </div>}
          </div>
          {freq === 'weekly' && <div className="space-y-1.5"><Label>Pada hari</Label>
            <DayToggles idPrefix="event-day" value={days.length ? days : startDay ? [weekday(startDay)] : []} onChange={setDays} />
          </div>}
          {freq !== 'none' && ends === 'until' && <div className="space-y-1.5"><Label>Sampai tanggal</Label><div><DatePicker value={until} min={startDay} clearable={false} timeZone={timeZone} label="Sampai tanggal" onChange={setUntil} /></div></div>}
          {freq !== 'none' && ends === 'count' && <div className="space-y-1.5"><Label htmlFor="event-count">Jumlah kali</Label><Input id="event-count" type="number" min={1} max={SCHEDULE_LIMITS.repeatCount} value={count} onChange={change => setCount(change.target.value)} /></div>}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5"><Label htmlFor="event-reminder">Pengingat</Label>
            <Select value={reminder} onValueChange={setReminder}>
              <SelectTrigger id="event-reminder" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Hanya saat mulai</SelectItem>
                {REMINDER_MINUTES.map(minutes => <SelectItem key={minutes} value={String(minutes)}>{REMINDER_LABELS[minutes]} dan saat mulai</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5"><Label htmlFor="event-location">Tempat atau tautan rapat</Label>
            <Input id="event-location" value={location} onChange={change => setLocation(change.target.value)} maxLength={SCHEDULE_LIMITS.location} placeholder="https://meet.google.com/… atau Ruang rapat lt. 2" />
          </div>
        </div>
        <div className="space-y-2 rounded-lg border p-3">
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="event-everyone" className="font-normal">Undang semua anggota ruang{room ? ` (${people.length})` : ''}</Label>
            <Switch id="event-everyone" checked={everyone} onCheckedChange={on => { setEveryone(on); if (!on && !participants.length) setParticipants(people.map(person => person.id)) }} />
          </div>
          {!everyone && <div className="flex items-center gap-2">
            <Avatars ids={participants} people={new Map(people.map(person => [person.id, person.fullName]))} max={6} />
            <PeoplePicker people={people} value={participants} onChange={setParticipants} title="Peserta" trigger={<Button type="button" variant="outline" size="sm">Pilih peserta ({participants.length})</Button>} />
          </div>}
        </div>
        <div className="space-y-1.5"><Label>Catatan</Label>
          <RichEditor key={editorKey} initial={notes} people={people} placeholder="Agenda, bahan yang perlu disiapkan… (@ untuk menyebut)" onChange={setNotes} className="min-h-24" />
        </div>
        {!event && <div className="flex items-start justify-between gap-3 rounded-lg border p-3">
          <div>
            <Label htmlFor="event-secret" className="flex items-center gap-1.5"><Lock className="size-3.5" />Rahasia</Label>
            <p className="text-xs text-muted-foreground">{secret ? 'Hanya peserta, kamu, dan Administrator yang bisa melihat jadwal ini.' : 'Semua anggota ruang bisa melihat jadwal ini.'}</p>
          </div>
          <Switch id="event-secret" checked={secret} onCheckedChange={setSecret} />
        </div>}
        </fieldset>
      </form>
      {(busy || failed) && <p role={failed ? 'alert' : 'status'} className="text-sm text-muted-foreground">{busy ? 'Menyimpan jadwal. Tunggu konfirmasi server…' : 'Jadwal belum terkonfirmasi. Draf tetap tersedia; periksa jadwal sebelum menyimpan lagi.'}</p>}
      <DialogFooter><Button type="submit" form="event-form" disabled={!title.trim() || !start || busy}>{busy ? 'Menyimpan…' : event ? 'Simpan' : 'Buat jadwal'}</Button></DialogFooter>
    </DialogContent>
  </Dialog>
}
