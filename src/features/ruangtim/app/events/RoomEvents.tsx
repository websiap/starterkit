/** @jsxImportSource react */
// A room's Jadwal tab: the month calendar or the agenda (phones open the agenda), "Buat jadwal" (also from a day of the
// calendar), and the archived events. The view and the month are in the URL.
import { lazy, Suspense, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { CalendarDays, Plus } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Tabs, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { EmptyState } from '@/ui/page'
import { can } from '../../access'
import type { Me, Room } from '../../contract'
import { addDays, dateFormat, dayKey, dayStart } from '../format'
import { RoomWorkspace } from '../RoomWorkspace'
import { eventHref, monthGrid, monthOf, rangeOfDays, useArchivedEvents, useEvents } from '../schedule'
import { Agenda, MonthGrid, MonthNav } from './Calendar'

const EventDialog = lazy(() => import('./EventDialog'))

type View = 'bulan' | 'agenda' | 'arsip'
const AGENDA_DAYS = 60

function Events({ room, me }: { room: Room; me: Me }) {
  const timeZone = me.company.timeZone
  const [params, setParams] = useSearchParams()
  const phone = typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches
  const view = (['bulan', 'agenda', 'arsip'] as const).find(value => value === params.get('view')) ?? (phone ? 'agenda' : 'bulan')
  const today = dayKey(Date.now(), timeZone)
  const month = /^\d{4}-\d{2}$/.test(params.get('bulan') ?? '') ? params.get('bulan')! : monthOf(Date.now(), timeZone)
  const [creating, setCreating] = useState<{ day?: string } | null>(null)
  const set = (changes: Record<string, string | null>) => setParams(current => {
    const next = new URLSearchParams(current)
    for (const [key, value] of Object.entries(changes)) if (value === null) next.delete(key); else next.set(key, value)
    return next
  }, { replace: true })

  const range = view === 'bulan' ? rangeOfDays(monthGrid(month), timeZone) : { from: dayStart(today, timeZone), to: dayStart(addDays(today, AGENDA_DAYS), timeZone) }
  const { data: items } = useEvents(room.id, range.from, range.to)
  const { data: archived } = useArchivedEvents(room.id, view === 'arsip')
  const mayCreate = !room.archived && can(room.myRole, 'item.create')
  const create = mayCreate ? <Button onClick={() => setCreating({})}><Plus />Buat jadwal</Button> : null

  return <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <Tabs value={view} onValueChange={value => set({ view: value })}>
        <TabsList><TabsTrigger value="bulan">Bulan</TabsTrigger><TabsTrigger value="agenda">Agenda</TabsTrigger><TabsTrigger value="arsip">Arsip</TabsTrigger></TabsList>
      </Tabs>
      {create}
    </div>
    {view === 'bulan' && <>
      <MonthNav month={month} today={today} onMonth={value => set({ bulan: value })} />
      {items ? <MonthGrid month={month} items={items} timeZone={timeZone} today={today} onDay={mayCreate ? day => setCreating({ day }) : undefined} />
        : <div className="h-96" role="status" aria-label="Memuat" />}
    </>}
    {view === 'agenda' && (!items ? <div className="h-32" role="status" aria-label="Memuat" />
      : !items.length ? <EmptyState icon={CalendarDays} title="Belum ada jadwal"
        description='Contoh: "Rapat mingguan" setiap Senin 10.00 dengan tautan Zoom, atau "Survei lokasi Bu Sari" Kamis depan. Peserta diingatkan sebelum mulai.' action={create} />
      : <Agenda items={items} timeZone={timeZone} empty="" />)}
    {view === 'arsip' && (!archived ? <div className="h-32" role="status" aria-label="Memuat" />
      : !archived.length ? <p className="rounded-lg border px-3 py-6 text-center text-sm text-muted-foreground">Belum ada jadwal yang diarsipkan.</p>
      : <ul className="divide-y rounded-lg border">{archived.map(event => <li key={event.id}>
        <Link to={eventHref(room.id, event.id)} className="flex items-center gap-3 px-3 py-2.5 text-sm hover:bg-accent/50">
          <span className="min-w-0 flex-1 truncate">{event.title}</span>
          <span className="text-xs text-muted-foreground">Diarsipkan {dateFormat(timeZone).format(event.archivedAt)}</span>
        </Link>
      </li>)}</ul>)}
    {creating && <Suspense fallback={null}><EventDialog me={me} open onOpenChange={open => { if (!open) setCreating(null) }} roomId={room.id} day={creating.day} /></Suspense>}
  </div>
}

export default function RoomEvents() {
  return <RoomWorkspace wide>{(room, me) => <Events room={room} me={me} />}</RoomWorkspace>
}
