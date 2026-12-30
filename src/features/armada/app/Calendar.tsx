/** @jsxImportSource react */
// Everybody's calendar. The month grid and the agenda follow usecase/ruangtim (app/events/Calendar.tsx).
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useOutletContext, useSearchParams } from 'react-router-dom'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { purposeLabel, type Calendar as Answer, type CalendarEntry } from '@/features/armada/contract'
import { byDay, daysOfMonth, monthGrid, weekOf, type Piece } from '@/features/armada/schedule'
import { shownLabel, type Shown } from '@/features/armada/status'
import { addDays, addMonths, clockText, dayOf, isDay } from '@/features/armada/time'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/ui/components/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { Tabs, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { PageHeader } from '@/ui/page'
import type { Workspace } from '@/ui/shared'
import { cn } from '@/ui/utils'
import { AreaLink } from './AreaLink'
import { BookingStatus } from './BookingStatus'
import { ALL_LIST, OWN_LIST } from './lists'
import { useOffice } from './office'

type View = 'bulan' | 'minggu' | 'daftar'
const VIEWS: { value: View; label: string }[] = [{ value: 'bulan', label: 'Bulan' }, { value: 'minggu', label: 'Minggu' }, { value: 'daftar', label: 'Daftar' }]
const WEEKDAYS = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min']
const LOOK: Partial<Record<Shown, string>> = {
  pending: 'border-warning bg-warning/15', approved: 'border-success bg-success/15', finished: 'border-muted-foreground/40 bg-muted',
}
const text = (day: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('id-ID', { ...options, timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`))
const longDay = (day: string) => text(day, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

export default function Calendar() {
  const office = useOffice()
  const [mobile] = useState(() => window.matchMedia('(max-width: 767px)').matches)
  const [params, setParams] = useSearchParams()
  const today = dayOf(Date.now(), office.zone)
  const asked = params.get('hari'), day = isDay(asked) ? asked : today, month = day.slice(0, 7)
  const view = VIEWS.find((item) => item.value === params.get('tampilan'))?.value ?? (mobile ? 'daftar' : 'bulan')
  const car = params.get('mobil') ?? 'all'
  const set = (patch: Record<string, string>) => setParams((current) => new URLSearchParams([...new Map([...current, ...Object.entries(patch)])]), { replace: true })

  const days = view === 'minggu' ? weekOf(day) : view === 'bulan' ? monthGrid(month) : daysOfMonth(month)
  const query = new URLSearchParams({ from: days[0]!, to: days.at(-1)!, ...(car !== 'all' && { car }) })
  const { data, error, isPlaceholderData } = useQuery<Answer>({ queryKey: [`/api/armada/calendar?${query}`], placeholderData: keepPreviousData })
  const pieces = byDay(data?.entries ?? [], days, office.zone)
  const move = (by: number) => set({ hari: view === 'minggu' ? addDays(day, 7 * by) : `${addMonths(month, by)}-01` })
  const unit = view === 'minggu' ? 'Minggu' : 'Bulan'
  const title = view === 'minggu' ? `${text(days[0]!, { day: 'numeric', month: 'short' })} – ${text(days[6]!, { day: 'numeric', month: 'short', year: 'numeric' })}` : text(`${month}-01`, { month: 'long', year: 'numeric' })

  return <div className="space-y-4">
    <PageHeader title="Kalender" description={`Siapa memakai mobil apa, dan kapan. Jam memakai waktu kantor (${office.short}).`} />
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
      <div className="flex items-center gap-1">
        <Button variant="outline" size="icon" className="size-9" aria-label={`${unit} sebelumnya`} onClick={() => move(-1)}><ChevronLeft /></Button>
        <Button variant="outline" onClick={() => set({ hari: today })}>Hari ini</Button>
        <Button variant="outline" size="icon" className="size-9" aria-label={`${unit} berikutnya`} onClick={() => move(1)}><ChevronRight /></Button>
      </div>
      <h2 className="text-lg font-medium" aria-live="polite">{title}</h2>
      <div className="flex flex-wrap items-center gap-3 sm:ml-auto">
        <Select value={car} onValueChange={(mobil) => set({ mobil })}>
          <SelectTrigger className="w-44" aria-label="Mobil"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="all">Semua mobil</SelectItem>{(data?.cars ?? []).map((item) => <SelectItem key={item.id} value={String(item.id)}>{item.name}</SelectItem>)}</SelectContent>
        </Select>
        <Tabs value={view} onValueChange={(tampilan) => set({ tampilan })}><TabsList aria-label="Tampilan">{VIEWS.map((item) => <TabsTrigger key={item.value} value={item.value}>{item.label}</TabsTrigger>)}</TabsList></Tabs>
      </div>
    </div>
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {!data ? !error && <Skeleton className="h-96 w-full" /> : <div className={cn('transition-opacity', isPlaceholderData && 'opacity-60')}>
      {view === 'bulan' ? <Month days={days} month={month} day={day} today={today} pieces={pieces} onDay={(hari, week) => set({ hari, ...(week && { tampilan: 'minggu' }) })} />
        : view === 'minggu' ? <Week days={days} today={today} pieces={pieces} />
        : <Agenda today={today} pieces={pieces} />}
    </div>}
    {view === 'bulan' && <ul className="flex flex-wrap gap-4 text-sm text-muted-foreground" aria-label="Arti warna">{(['pending', 'approved', 'finished'] as const).map((shown) => <li key={shown} className="flex items-center gap-2"><span className={cn('size-3 rounded-sm border', LOOK[shown])} />{shownLabel(shown)}</li>)}</ul>}
  </div>
}

type Pieces = Map<string, Piece<CalendarEntry>[]>
const usePieceTime = () => {
  const { zone } = useOffice()
  // A part that ends with the day ends at 24.00.
  return ({ from, to }: Piece<CalendarEntry>) => `${clockText(from, zone)}–${to > from && clockText(to, zone) === '00.00' ? '24.00' : clockText(to, zone)}`
}

/** Opens the booking for its booker and admins, and a small card with the same fields for everybody else. */
function Entry({ entry, className, children }: { entry: CalendarEntry; className?: string; children: ReactNode }) {
  const { user } = useOutletContext<Workspace>(), office = useOffice()
  if (entry.own || user.role === 'admin') return <AreaLink to={`${(entry.own ? OWN_LIST : ALL_LIST).to}/${entry.id}`} className={className}>{children}</AreaLink>
  return <Popover>
    <PopoverTrigger asChild><button type="button" className={cn('text-left', className)}>{children}</button></PopoverTrigger>
    <PopoverContent className="space-y-1.5 text-sm">
      <p className="font-medium">{entry.car.name}</p>
      <p>{office.range(entry.starts_at, entry.held_until)} {office.short}</p>
      <p>{entry.booker} · {purposeLabel(entry.purpose)}</p>
      <BookingStatus booking={{ shown: entry.shown, mark: null }} />
    </PopoverContent>
  </Popover>
}

/** `onDay` opens the day's week, except below `lg`: the cells have no room for names there, so the chosen day is listed below the month. */
function Month({ days, month, day: chosen, today, pieces, onDay }: { days: string[]; month: string; day: string; today: string; pieces: Pieces; onDay: (day: string, week: boolean) => void }) {
  const { zone } = useOffice()
  const list = useRef<HTMLDivElement>(null), tapped = useRef(false)
  const show = () => list.current?.scrollIntoView({ block: 'nearest' })
  const open = (day: string) => {
    const narrow = window.matchMedia('(max-width: 1023px)').matches
    onDay(day, !narrow)
    if (narrow && day === chosen) show()
    else tapped.current = narrow
  }
  // Once the chosen day's list is there.
  useEffect(() => { if (tapped.current) { tapped.current = false; show() } }, [chosen])
  return <>
    <div className="overflow-hidden rounded-lg border">
      <div className="grid grid-cols-7 border-b bg-muted/50 text-center text-xs font-medium text-muted-foreground">{WEEKDAYS.map((label) => <div key={label} className="py-1.5">{label}</div>)}</div>
      <div className="grid grid-cols-7">{days.map((day) => {
        const list = pieces.get(day)!
        return <div key={day} className={cn('relative min-h-16 min-w-0 border-r border-b p-1 lg:min-h-28 [&:nth-child(7n)]:border-r-0', !day.startsWith(month) && 'bg-muted/30 text-muted-foreground', day === chosen && 'max-lg:bg-accent')}>
          {/* Below `lg` the whole cell is the button. */}
          <button type="button" onClick={() => open(day)} aria-label={`${longDay(day)}: ${list.length} pesanan`} aria-current={day === today ? 'date' : undefined}
            className={cn('mb-1 flex size-6 items-center justify-center rounded-full text-xs hover:bg-accent max-lg:after:absolute max-lg:after:inset-0', day === today && 'bg-primary font-semibold text-primary-foreground hover:bg-primary')}>{Number(day.slice(8))}</button>
          <ul className="space-y-1">{list.slice(0, 3).map(({ entry, from }) => <li key={entry.id}>
            <span className={cn('block h-1.5 rounded-full border lg:hidden', LOOK[entry.shown])} />
            {/* Names wrap: cut to one line they could not be told apart. */}
            <Entry entry={entry} className={cn('block w-full rounded border-l-2 px-1 py-0.5 text-xs leading-tight break-words text-foreground hover:opacity-80 max-lg:hidden', LOOK[entry.shown])}>
              <span className="block"><span className="tabular-nums">{clockText(from, zone)}</span> {entry.car.name}</span>
              <span className="block font-semibold">{entry.own ? 'Anda' : entry.booker}</span><span className="sr-only">, {purposeLabel(entry.purpose)}, {shownLabel(entry.shown)}</span>
            </Entry>
          </li>)}</ul>
          {list.length > 3 && <><span className="mt-1 block text-xs text-muted-foreground lg:hidden" aria-hidden>+{list.length - 3}</span>
            <button type="button" onClick={() => open(day)} className="mt-1 text-xs text-muted-foreground hover:underline max-lg:hidden">+{list.length - 3} lagi</button></>}
        </div>
      })}</div>
    </div>
    {/* The margin keeps it clear of the phone's bottom bar when it scrolls into view. */}
    <div ref={list} className="mt-4 scroll-mt-16 scroll-mb-24 lg:hidden" aria-live="polite">
      <Day day={chosen} today={today} list={pieces.get(chosen) ?? []} />
    </div>
  </>
}

function Week({ days, today, pieces }: { days: string[]; today: string; pieces: Pieces }) {
  const time = usePieceTime()
  return <div className="grid gap-px overflow-hidden rounded-lg border bg-border lg:grid-cols-7">{days.map((day, index) => <section key={day} className="min-w-0 space-y-2 bg-background p-2 lg:min-h-80">
    <h3 className={cn('text-sm font-medium', day === today ? 'text-primary' : 'text-muted-foreground')} aria-current={day === today ? 'date' : undefined}>{WEEKDAYS[index]}, {text(day, { day: 'numeric', month: 'short' })}</h3>
    <ul className="space-y-2">{pieces.get(day)!.map((piece) => <li key={piece.entry.id}>
      <Entry entry={piece.entry} className={cn('block w-full rounded-md border-l-4 px-2 py-1.5 text-sm hover:opacity-80', LOOK[piece.entry.shown])}>
        <Lines piece={piece} time={time(piece)} />
        <span className="block text-xs text-muted-foreground">{shownLabel(piece.entry.shown)}</span>
      </Entry>
    </li>)}</ul>
  </section>)}</div>
}

function Agenda({ today, pieces }: { today: string; pieces: Pieces }) {
  const filled = [...pieces].filter(([, list]) => list.length > 0)
  if (!filled.length) return <p className="rounded-lg border px-3 py-10 text-center text-sm text-muted-foreground">Tidak ada pesanan pada bulan ini.</p>
  return <div className="space-y-5">{filled.map(([day, list]) => <Day key={day} day={day} today={today} list={list} />)}</div>
}

function Day({ day, today, list }: { day: string; today: string; list: Piece<CalendarEntry>[] }) {
  const time = usePieceTime()
  return <section className="space-y-2">
    <h3 className={cn('text-sm font-medium', day === today ? 'text-primary' : 'text-muted-foreground')}>{longDay(day)}{day === today && ' (hari ini)'}</h3>
    {!list.length ? <p className="text-sm text-muted-foreground">Tidak ada pesanan pada tanggal ini.</p> : <ul className="divide-y overflow-hidden rounded-lg border">{list.map((piece) => <li key={piece.entry.id}>
      <Entry entry={piece.entry} className={cn('flex w-full flex-wrap items-center justify-between gap-2 border-l-4 bg-card px-3 py-2.5 text-sm hover:bg-accent', LOOK[piece.entry.shown]?.split(' ')[0])}>
        <span className="min-w-0"><Lines piece={piece} time={time(piece)} /></span><BookingStatus booking={{ shown: piece.entry.shown, mark: null }} />
      </Entry>
    </li>)}</ul>}
  </section>
}

const Lines = ({ piece: { entry }, time }: { piece: Piece<CalendarEntry>; time: string }) => <>
  <span className="block tabular-nums">{time}</span>
  <span className="block font-medium break-words">{entry.car.name}</span>
  <span className="block break-words">{entry.own ? 'Anda' : entry.booker} · {purposeLabel(entry.purpose)}</span>
</>
