/** @jsxImportSource react */
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { CalendarRange, X } from 'lucide-react'
import { periodAt, periodOf, shiftMonth } from '@/features/attendance/month'
import { isIsoDate } from '@/features/common/contract'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/ui/components/popover'
import { PERIOD_LABELS, formatRange, presetRange, type DateRange } from '@/ui/period'

/**
 * The page's date range from its URL (`from`, `to`), or null until there is one. A page opened without a valid range gets
 * `initial` (null while unknown). Render the table only once this returns a range: without one it would load every row.
 */
export function usePeriod(initial: DateRange | null): DateRange | null {
  const [params, setParams] = useSearchParams()
  const from = params.get('from'); const to = params.get('to')
  const range = isIsoDate(from) && isIsoDate(to) ? { from, to } : null
  const missing = range === null
  const first = initial?.from; const last = initial?.to
  useEffect(() => {
    if (!missing || !first || !last) return
    // Replaces the history entry, so Back leaves the page instead of returning to the address without a range.
    setParams((now) => { const next = new URLSearchParams(now); next.set('from', first); next.set('to', last); return next }, { replace: true })
  }, [missing, first, last, setParams])
  return range
}

type Preset = { label: string; range: DateRange }

/** The quick choices. With a period end day, the period running now and the one before it come first; without one they are the calendar months. */
export function periodPresets(today: string, endDay: number): Preset[] {
  const calendar = (preset: 'today' | 'this_month' | 'last_month' | 'this_year'): Preset => ({ label: PERIOD_LABELS[preset], range: presetRange(preset, today) })
  const current = periodAt(today, endDay)
  const range = ({ from, to }: DateRange): DateRange => ({ from, to })
  return [
    calendar('today'),
    ...(endDay > 0 ? [{ label: 'Periode ini', range: range(current) }, { label: 'Periode lalu', range: range(periodOf(shiftMonth(current.month, -1), endDay)) }] : []),
    calendar('this_month'), calendar('last_month'), calendar('this_year'),
  ]
}

const same = (a: DateRange, b: DateRange) => a.from === b.from && a.to === b.to

/** The date range beside a table's other filters. Like the starter's PeriodPicker, whose presets cannot follow the period end day. */
export function PeriodFilter({ value, today, endDay, onChange }: { value: DateRange; today: string; endDay: number; onChange: (range: DateRange) => void }) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(value)
  const presets = periodPresets(today, endDay)
  const chosen = presets.find((preset) => same(preset.range, value))
  const invalid = !draft.from || !draft.to || draft.from > draft.to
  const pick = (range: DateRange) => { onChange(range); setOpen(false) }

  return <Popover open={open} onOpenChange={(next) => { setOpen(next); if (next) setDraft(value) }}>
    <PopoverTrigger asChild>
      <Button type="button" variant="outline" className="h-9 justify-start px-3 font-normal">
        <CalendarRange />
        <span className="truncate">{chosen ? <>{chosen.label} <span className="text-muted-foreground">· {formatRange(value)}</span></> : formatRange(value)}</span>
      </Button>
    </PopoverTrigger>
    <PopoverContent align="start" className="w-auto p-0">
      <div className="flex flex-col sm:flex-row">
        <div className="grid grid-cols-2 gap-1 border-b p-2 sm:flex sm:w-44 sm:flex-col sm:border-r sm:border-b-0">
          {presets.map((preset) => <Button key={preset.label} type="button" size="sm" variant={preset === chosen ? 'secondary' : 'ghost'} className="justify-start" onClick={() => pick(preset.range)}>{preset.label}</Button>)}
        </div>
        <form className="space-y-3 p-3" onSubmit={(event) => { event.preventDefault(); if (!invalid) pick(draft) }}>
          <p className="text-sm font-medium">{PERIOD_LABELS.custom}</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-1">
            <div className="space-y-1"><Label htmlFor="period-from" className="text-xs">Dari</Label><Input id="period-from" type="date" value={draft.from} max={draft.to || undefined} onChange={(event) => setDraft({ ...draft, from: event.target.value })} /></div>
            <div className="space-y-1"><Label htmlFor="period-to" className="text-xs">Sampai</Label><Input id="period-to" type="date" value={draft.to} min={draft.from || undefined} onChange={(event) => setDraft({ ...draft, to: event.target.value })} /></div>
          </div>
          <Button type="submit" size="sm" className="w-full" disabled={invalid}>Terapkan</Button>
        </form>
      </div>
    </PopoverContent>
  </Popover>
}

/** Shown when a link (the monthly recap's) narrowed the table to one employee. There is no picker: the search box finds a name. */
export const EmployeeChip = ({ name, onClear }: { name: string; onClear: () => void }) =>
  <Button type="button" variant="secondary" size="sm" className="h-9 max-w-56" onClick={onClear} aria-label={`Hapus filter karyawan ${name}`}><span className="truncate">{name}</span><X /></Button>
