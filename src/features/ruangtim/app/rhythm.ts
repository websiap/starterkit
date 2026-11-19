// A leader's week on Beranda (SPEC "A leader's week"): Rencana minggu ini on Mondays, Tinjau minggu ini from Friday
// noon, in the company's time zone. Pure.
import { dayKey, toInputValue, weekday } from './format'

export type Rhythm = 'plan' | 'review' | null

export function rhythmOf(now: number, timeZone: string): Rhythm {
  const day = weekday(dayKey(now, timeZone))
  if (day === 0) return 'plan'
  const hour = Number(toInputValue(now, timeZone).slice(11, 13))
  return day === 4 && hour >= 12 ? 'review' : null
}
