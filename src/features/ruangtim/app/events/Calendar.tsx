/** @jsxImportSource react */
// The calendar pieces of Jadwal and Jadwal Saya: a month grid (Monday first) and an agenda grouped by day. Both show
// occurrences; a click opens the event at that occurrence. Days are the company's time zone.
import { Link } from 'react-router-dom'
import { ChevronLeft, ChevronRight, Lock, MapPin, Repeat } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { cn } from '@/ui/utils'
import type { EventOccurrence } from '../../contract-schedule'
import { WEEKDAY_SHORT } from '../../recurrence'
import { addDays, dayKey } from '../format'
import { eventHref, longDay, monthGrid, shiftMonth, timeRange } from '../schedule'

const monthLabel = (month: string) => new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month}-15T00:00:00Z`))

const linkOf = (item: EventOccurrence) => eventHref(item.roomId, item.eventId, item.repeating ? item.start : null)

/** Occurrences by day key (an event over several days shows on each). */
function byDay(items: EventOccurrence[], timeZone: string) {
  const days = new Map<string, EventOccurrence[]>()
  for (const item of items) {
    let key = dayKey(item.start, timeZone)
    const last = dayKey(Math.max(item.start, item.end - 1), timeZone)
    for (let guard = 0; guard < 62; guard++) {
      days.set(key, [...(days.get(key) ?? []), item])
      if (key >= last) break
      key = addDays(key, 1)
    }
  }
  return days
}

export function MonthNav({ month, onMonth, today }: { month: string; onMonth: (month: string) => void; today: string }) {
  return <div className="flex items-center gap-1">
    <Button variant="outline" size="icon" className="size-8" aria-label="Bulan sebelumnya" onClick={() => onMonth(shiftMonth(month, -1))}><ChevronLeft /></Button>
    <Button variant="outline" size="sm" onClick={() => onMonth(today.slice(0, 7))}>Hari ini</Button>
    <Button variant="outline" size="icon" className="size-8" aria-label="Bulan berikutnya" onClick={() => onMonth(shiftMonth(month, 1))}><ChevronRight /></Button>
    <span className="ml-2 text-sm font-medium capitalize">{monthLabel(month)}</span>
  </div>
}

export function MonthGrid({ month, items, timeZone, today, onDay, showRoom = false }: {
  month: string; items: EventOccurrence[]; timeZone: string; today: string; onDay?: (day: string) => void; showRoom?: boolean
}) {
  const days = monthGrid(month)
  const grouped = byDay(items, timeZone)
  return <div className="overflow-hidden rounded-lg border">
    <div className="grid grid-cols-7 border-b bg-muted/50 text-center text-xs font-medium text-muted-foreground">
      {WEEKDAY_SHORT.map(label => <div key={label} className="py-1.5">{label}</div>)}
    </div>
    <div className="grid grid-cols-7">
      {days.map(day => {
        const list = grouped.get(day) ?? []
        const outside = day.slice(0, 7) !== month
        return <div key={day} className={cn('group min-h-24 border-r border-b p-1 last:border-r-0 [&:nth-child(7n)]:border-r-0', outside && 'bg-muted/30 text-muted-foreground')}>
          <div className="flex items-center justify-between">
            <span className={cn('flex size-6 items-center justify-center rounded-full text-xs', day === today && 'bg-primary font-semibold text-primary-foreground')}>{Number(day.slice(8, 10))}</span>
            {onDay && <button type="button" onClick={() => onDay(day)} aria-label={`Buat jadwal ${longDay(day, timeZone)}`}
              className="hidden size-6 items-center justify-center rounded text-muted-foreground hover:bg-accent group-hover:flex">+</button>}
          </div>
          <ul className="space-y-0.5">
            {list.slice(0, 3).map(item => <li key={`${item.eventId}-${item.start}`}>
              <Link to={linkOf(item)} title={`${item.title}${showRoom ? ` · ${item.roomName}` : ''}`}
                className={cn('block truncate rounded px-1 py-0.5 text-[11px] leading-tight hover:opacity-80', item.mine ? 'bg-primary/15 text-foreground' : 'bg-muted text-muted-foreground')}>
                {!item.allDay && <span className="mr-1 tabular-nums">{new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', timeZone }).format(item.start)}</span>}
                {item.title}
              </Link>
            </li>)}
            {list.length > 3 && <li className="px-1 text-[11px] text-muted-foreground">+{list.length - 3} lagi</li>}
          </ul>
        </div>
      })}
    </div>
  </div>
}

export function Agenda({ items, timeZone, showRoom = false, empty }: { items: EventOccurrence[]; timeZone: string; showRoom?: boolean; empty: string }) {
  if (!items.length) return <p className="rounded-lg border px-3 py-6 text-center text-sm text-muted-foreground">{empty}</p>
  const groups = [...byDay(items, timeZone).entries()].sort(([a], [b]) => a.localeCompare(b))
  return <div className="space-y-4">
    {groups.map(([day, list]) => <section key={day} className="space-y-1.5">
      <h3 className="text-sm font-medium capitalize text-muted-foreground">{longDay(day, timeZone)}</h3>
      <ul className="divide-y rounded-lg border">{list.map(item => <li key={`${item.eventId}-${item.start}`}>
        <Link to={linkOf(item)} className="flex items-start gap-3 px-3 py-2.5 hover:bg-accent/50">
          <span className="w-24 shrink-0 pt-0.5 text-sm tabular-nums text-muted-foreground">{timeRange(item, timeZone)}</span>
          <span className="min-w-0 flex-1 space-y-0.5">
            <span className="flex items-center gap-1.5 truncate text-sm font-medium">
              {item.secret && <Lock className="size-3.5 shrink-0 text-muted-foreground" aria-label="Rahasia" />}
              {item.title}
              {item.repeating && <Repeat className="size-3.5 shrink-0 text-muted-foreground" aria-label="Berulang" />}
            </span>
            {(showRoom || item.location) && <span className="flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
              {showRoom && <span>{item.roomName}</span>}
              {item.location && <span className="flex min-w-0 items-center gap-1 truncate"><MapPin className="size-3" />{item.location}</span>}
            </span>}
          </span>
          {!item.mine && <span className="shrink-0 text-xs text-muted-foreground">Bukan peserta</span>}
        </Link>
      </li>)}</ul>
    </section>)}
  </div>
}
