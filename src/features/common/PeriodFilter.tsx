/** @jsxImportSource react */
import { useEffect } from 'react'
import { useSearchParams } from 'react-router-dom'
import { X } from 'lucide-react'
import { isIsoDate } from '@/features/common/contract'
import { Button } from '@/ui/components/button'
import { PeriodPicker } from '@/ui/PeriodPicker'
import { presetRange, todayIn, type DateRange } from '@/ui/period'

const PRESETS = ['today', 'this_month', 'last_month', 'this_year'] as const

/**
 * The page's date range from its URL (`from`, `to`), or null until there is one. A page opened without a valid range gets
 * the current month in `timezone`. Render the table only once this returns a range: without one it would load every row.
 */
export function usePeriod(timezone: string | undefined): DateRange | null {
  const [params, setParams] = useSearchParams()
  const from = params.get('from'); const to = params.get('to')
  const range = isIsoDate(from) && isIsoDate(to) ? { from, to } : null
  const missing = range === null
  useEffect(() => {
    if (!missing || !timezone) return
    // Replaces the history entry, so Back leaves the page instead of returning to the address without a range.
    setParams((current) => { const next = new URLSearchParams(current); for (const [key, value] of Object.entries(presetRange('this_month', todayIn(timezone)))) next.set(key, value); return next }, { replace: true })
  }, [missing, timezone, setParams])
  return range
}

/** The date range beside a table's other filters. */
export const PeriodFilter = ({ value, timezone, onChange }: { value: DateRange; timezone: string; onChange: (range: DateRange) => void }) =>
  <PeriodPicker value={value} onChange={onChange} today={todayIn(timezone)} presets={PRESETS} className="h-9 px-3" />

/** Shown when a link (the monthly recap's) narrowed the table to one employee. There is no picker: the search box finds a name. */
export const EmployeeChip = ({ name, onClear }: { name: string; onClear: () => void }) =>
  <Button type="button" variant="secondary" size="sm" className="h-9 max-w-56" onClick={onClear} aria-label={`Hapus filter karyawan ${name}`}><span className="truncate">{name}</span><X /></Button>
