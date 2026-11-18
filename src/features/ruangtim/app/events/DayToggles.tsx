/** @jsxImportSource react */
// Seven day toggles, Monday first (events' weekly repeat, check-ins, recurring cards).
import { WEEKDAY_SHORT, type Weekday } from '../../recurrence'

export function DayToggles({ value, onChange, idPrefix }: { value: number[]; onChange: (days: Weekday[]) => void; idPrefix: string }) {
  return <div className="flex flex-wrap gap-1" role="group" aria-label="Hari">
    {WEEKDAY_SHORT.map((label, day) => <button key={day} id={`${idPrefix}-${day}`} type="button" aria-pressed={value.includes(day)}
      onClick={() => onChange((value.includes(day) ? value.filter(d => d !== day) : [...value, day]).sort() as Weekday[])}
      className="h-8 min-w-11 rounded-md border px-2 text-sm aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground">{label}</button>)}
  </div>
}

