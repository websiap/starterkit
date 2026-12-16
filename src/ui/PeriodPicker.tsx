/** @jsxImportSource react */
import { useState } from 'react'
import { CalendarRange } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/ui/components/popover'
import { PERIOD_LABELS, PERIOD_PRESETS, detectPreset, formatRange, presetRange, todayIn, type DateRange } from '@/ui/period'
import { cn } from '@/ui/utils'
import { t } from '@/locale'

/**
 * A date range for a report or list: presets (this month, last quarter, this fiscal year …) or two dates. `today`
 * defaults to today in the browser's time zone; pass the business's (`todayIn('Asia/Jakarta')`) for reports.
 * `fiscalStartMonth` (1–12) shifts the year and quarter presets.
 */
export function PeriodPicker({ value, onChange, today, fiscalStartMonth = 1, presets = PERIOD_PRESETS, className }: {
  value: DateRange
  onChange: (range: DateRange) => void
  today?: string
  fiscalStartMonth?: number
  presets?: readonly (typeof PERIOD_PRESETS[number])[]
  className?: string
}) {
  const now = today ?? todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone)
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(value)
  const current = detectPreset(value, now, fiscalStartMonth)
  const invalid = !draft.from || !draft.to || draft.from > draft.to

  return <Popover open={open} onOpenChange={(next) => { setOpen(next); if (next) setDraft(value) }}>
    <PopoverTrigger asChild>
      <Button type="button" variant="outline" className={cn('justify-start font-normal', className)}>
        <CalendarRange />
        <span className="truncate">{current === 'custom' ? formatRange(value) : <>{PERIOD_LABELS[current]} <span className="text-muted-foreground">· {formatRange(value)}</span></>}</span>
      </Button>
    </PopoverTrigger>
    <PopoverContent align="start" className="w-auto p-0">
      <div className="flex flex-col sm:flex-row">
        <div className="grid grid-cols-2 gap-1 border-b p-2 sm:flex sm:w-48 sm:flex-col sm:border-r sm:border-b-0">
          {presets.map((preset) => <Button key={preset} type="button" size="sm" variant={current === preset ? 'secondary' : 'ghost'} className="justify-start"
            onClick={() => { onChange(presetRange(preset, now, fiscalStartMonth)); setOpen(false) }}>{PERIOD_LABELS[preset]}</Button>)}
        </div>
        <form className="space-y-3 p-3" onSubmit={(event) => { event.preventDefault(); if (!invalid) { onChange(draft); setOpen(false) } }}>
          <p className="text-sm font-medium">{PERIOD_LABELS.custom}</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-1">
            <div className="space-y-1"><Label htmlFor="period-from" className="text-xs">{t('Dari')}</Label><Input id="period-from" type="date" value={draft.from} max={draft.to || undefined} onChange={(event) => setDraft({ ...draft, from: event.target.value })} /></div>
            <div className="space-y-1"><Label htmlFor="period-to" className="text-xs">{t('Sampai')}</Label><Input id="period-to" type="date" value={draft.to} min={draft.from || undefined} onChange={(event) => setDraft({ ...draft, to: event.target.value })} /></div>
          </div>
          <Button type="submit" size="sm" className="w-full" disabled={invalid}>{t('Terapkan')}</Button>
        </form>
      </div>
    </PopoverContent>
  </Popover>
}
