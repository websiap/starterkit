/** @jsxImportSource react */
import { useState } from 'react'
import { AlarmClock, AlarmClockOff } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/ui/components/popover'
import { isoDateInTimezone } from '@/features/alurkerja/dates'

const DAY = 86_400_000

/** Puts a task off until the morning of a day, or ends that. `save(null)` ends it. */
export function SnoozeButton({ snoozedUntil, timezone, label, compact = false, save }: {
  snoozedUntil: number | null
  timezone: string
  /** Name of the task, for screen readers. */
  label: string
  compact?: boolean
  save: (date: string | null) => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const day = (offset: number) => isoDateInTimezone(Date.now() + offset * DAY, timezone)

  async function run(date: string | null) {
    setBusy(true)
    try {
      await save(date)
      setOpen(false)
      toast.success(date ? 'Tugas ditunda.' : 'Penundaan diakhiri.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menunda tugas.')
    } finally {
      setBusy(false)
    }
  }

  if (snoozedUntil !== null) {
    return (
      <Button
        variant={compact ? 'ghost' : 'outline'}
        size={compact ? 'icon' : 'sm'}
        className={compact ? 'size-7 shrink-0' : undefined}
        disabled={busy}
        title="Akhiri penundaan"
        aria-label={`Akhiri penundaan ${label}`}
        onClick={() => void run(null)}
      >
        <AlarmClockOff className="size-3.5" />
        {!compact && 'Akhiri penundaan'}
      </Button>
    )
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant={compact ? 'ghost' : 'outline'} size={compact ? 'icon' : 'sm'} className={compact ? 'size-7 shrink-0' : undefined} aria-label={`Tunda ${label}`}>
          <AlarmClock className="size-3.5" />
          {!compact && 'Tunda'}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-60 space-y-2 p-3">
        <p className="text-xs text-muted-foreground">Pengingat ditahan sampai pukul 08.00 pada hari yang dipilih.</p>
        {([['Besok', 1], ['3 hari lagi', 3], ['Minggu depan', 7]] as const).map(([text, offset]) => (
          <Button key={offset} variant="ghost" size="sm" className="w-full justify-start" disabled={busy} onClick={() => void run(day(offset))}>{text}</Button>
        ))}
        <form
          className="flex gap-2 border-t pt-2"
          onSubmit={(e) => {
            e.preventDefault()
            const date = new FormData(e.currentTarget).get('date')
            if (typeof date === 'string' && date) void run(date)
          }}
        >
          <Input type="date" name="date" required min={day(1)} max={day(365)} aria-label="Tunda sampai tanggal" className="h-8 min-w-0 flex-1" />
          <Button type="submit" size="sm" disabled={busy}>Tunda</Button>
        </form>
      </PopoverContent>
    </Popover>
  )
}
