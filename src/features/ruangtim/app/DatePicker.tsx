/** @jsxImportSource react */
// One date field for the whole app instead of the browser's own inputs (which show "dd/mm/yyyy, --.--" and differ per
// browser): a button with the date in words, a popover with quick picks, a month, and an optional time. Values are wall
// clock strings in the company's time zone, like the inputs they replace: `YYYY-MM-DD`, or `YYYY-MM-DDTHH:mm` with a time.
import { useState } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight, X } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/ui/components/popover'
import { cn } from '@/ui/utils'
import { addDays, dayKey, fromInputValue, toInputValue, weekday } from './format'
import { monthGrid, shiftMonth } from './schedule'

const WEEKDAYS = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min']
const DEFAULT_TIME = '17:00'

const keyDate = (key: string) => { const [y, m, d] = key.split('-').map(Number); return new Date(Date.UTC(y!, m! - 1, d!)) }

/** "Sen, 14 Des", with the year when it is not this year's. */
function dayLabel(key: string, today: string) {
  const sameYear = key.slice(0, 4) === today.slice(0, 4)
  return new Intl.DateTimeFormat('id-ID', { weekday: 'short', day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }), timeZone: 'UTC' }).format(keyDate(key))
}

const monthLabel = (month: string) => new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(keyDate(`${month}-01`))

/**
 * A date (and, with `withTime`, a time) as a button that opens a picker. `value` is `''`, `YYYY-MM-DD`, or
 * `YYYY-MM-DDTHH:mm`; `onChange` gets the same shape (`''` when cleared, only if `clearable`).
 */
export function DatePicker({ value, onChange, timeZone, withTime = false, clearable = true, placeholder = 'Pilih tanggal', label, disabled, danger, className, min }: {
  value: string
  onChange: (value: string) => void
  timeZone: string
  withTime?: boolean
  clearable?: boolean
  placeholder?: string
  /** The accessible name of the button ("Tenggat"). */
  label?: string
  disabled?: boolean
  /** Shows the date in red (an overdue due date). */
  danger?: boolean
  className?: string
  /** The first day that may be picked (`YYYY-MM-DD`). */
  min?: string
}) {
  const today = dayKey(Date.now(), timeZone)
  const day = value.slice(0, 10)
  const time = value.length > 10 ? value.slice(11, 16) : ''
  const [open, setOpen] = useState(false)
  const [month, setMonth] = useState((day || today).slice(0, 7))
  // The time being typed: saved when the popover closes, not on every keystroke (each save is a change in the log).
  const [draftTime, setDraftTime] = useState(time || DEFAULT_TIME)

  function pick(key: string, close = true) {
    onChange(withTime ? `${key}T${draftTime}` : key)
    if (close) setOpen(false)
  }
  function changeOpen(next: boolean) {
    if (next) { setMonth((day || today).slice(0, 7)); setDraftTime(time || DEFAULT_TIME) }
    else if (withTime && day && draftTime && draftTime !== time) onChange(`${day}T${draftTime}`)
    setOpen(next)
  }
  const nextMonday = addDays(today, 7 - weekday(today))
  const quick: [string, string][] = [['Hari ini', today], ['Besok', addDays(today, 1)], ['Senin depan', nextMonday], ['Minggu depan', addDays(today, 7)]]

  return <Popover open={open} onOpenChange={changeOpen}>
    <div className={cn('inline-flex items-center', className)}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" size="sm" disabled={disabled} aria-label={label ? `${label}: ${day ? dayLabel(day, today) : 'kosong'}` : undefined}
          className={cn('h-8 justify-start gap-1.5 px-2.5 font-normal', !day && 'text-muted-foreground', danger && 'border-destructive/40 text-destructive', clearable && day && 'rounded-r-none')}>
          <CalendarDays className="size-4 opacity-70" />
          {day ? <span>{dayLabel(day, today)}{withTime && time ? ` · ${time.replace(':', '.')}` : ''}</span> : <span>{placeholder}</span>}
        </Button>
      </PopoverTrigger>
      {clearable && day && !disabled && <Button type="button" variant="outline" size="icon" className="size-8 rounded-l-none border-l-0 text-muted-foreground" aria-label={label ? `Hapus ${label.toLowerCase()}` : 'Hapus tanggal'} onClick={() => onChange('')}>
        <X className="size-3.5" />
      </Button>}
    </div>
    <PopoverContent align="start" className="w-72 p-0">
      <div className="grid grid-cols-2 gap-1 border-b p-2">
        {quick.map(([text, key]) => <Button key={text} type="button" variant="ghost" size="sm" className="justify-between font-normal" disabled={!!min && key < min} onClick={() => pick(key)}>
          {text}<span className="text-xs text-muted-foreground">{dayLabel(key, today).split(',')[0]}</span>
        </Button>)}
      </div>
      <div className="p-2">
        <div className="mb-1 flex items-center justify-between">
          <Button type="button" variant="ghost" size="icon" className="size-7" aria-label="Bulan sebelumnya" onClick={() => setMonth(shiftMonth(month, -1))}><ChevronLeft /></Button>
          <span className="text-sm font-medium capitalize">{monthLabel(month)}</span>
          <Button type="button" variant="ghost" size="icon" className="size-7" aria-label="Bulan berikutnya" onClick={() => setMonth(shiftMonth(month, 1))}><ChevronRight /></Button>
        </div>
        <div className="grid grid-cols-7 text-center text-[11px] text-muted-foreground">{WEEKDAYS.map(name => <span key={name} className="py-1">{name}</span>)}</div>
        <div role="grid" aria-label={monthLabel(month)} className="grid grid-cols-7 gap-0.5">
          {monthGrid(month).map(key => {
            const outside = key.slice(0, 7) !== month
            const chosen = key === day
            return <button key={key} type="button" disabled={!!min && key < min} onClick={() => pick(key, !withTime)} aria-pressed={chosen} aria-label={dayLabel(key, today)}
              className={cn('flex h-8 items-center justify-center rounded-md text-sm tabular-nums hover:bg-accent disabled:pointer-events-none disabled:opacity-30',
                outside && 'text-muted-foreground/60', key === today && !chosen && 'font-semibold text-primary', chosen && 'bg-primary text-primary-foreground hover:bg-primary')}>
              {Number(key.slice(8))}
            </button>
          })}
        </div>
      </div>
      {withTime && <div className="flex items-center gap-2 border-t p-2">
        <label htmlFor="date-picker-time" className="text-sm text-muted-foreground">Jam</label>
        <Input id="date-picker-time" type="time" className="h-8 w-28" value={draftTime} disabled={!day}
          onChange={event => { if (event.target.value) setDraftTime(event.target.value) }} />
        <Button type="button" size="sm" variant="outline" className="ml-auto" onClick={() => changeOpen(false)}>Selesai</Button>
      </div>}
    </PopoverContent>
  </Popover>
}

/** A start or due time (a timestamp) as a `DatePicker` with a time, in the company's time zone. */
export function MomentPicker({ value, onChange, timeZone, ...rest }: { value: number | null; onChange: (at: number | null) => void; timeZone: string } & Omit<Parameters<typeof DatePicker>[0], 'value' | 'onChange' | 'timeZone' | 'withTime'>) {
  return <DatePicker {...rest} withTime timeZone={timeZone} value={toInputValue(value, timeZone)}
    onChange={next => { const at = next ? fromInputValue(next, timeZone) : null; if (at !== value) onChange(at) }} />
}
