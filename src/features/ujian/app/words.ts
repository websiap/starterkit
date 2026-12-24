import { usePublicSettings } from '@/ui/site'
import { KINDS, wordsOf, zoneOf, type Words } from '../kinds'

/** The words for a participant, group, subject, and teacher at this institution (SPEC 4). */
export const useWords = (): Words => wordsOf(usePublicSettings()['ujian.kind'])
/** Dates and times on the institution's clock, whatever the device is set to: `Sen, 5 Jan 2026` and `08.30`. */
export function useClock() {
  const name = usePublicSettings()['ujian.timezone'] ?? 'WIB', { zone: timeZone, offset } = zoneOf(name)
  const format = (options: Intl.DateTimeFormatOptions) => (iso: string | number) => new Intl.DateTimeFormat('id-ID', { timeZone, ...options }).format(new Date(iso))
  const day = format({ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }), time = format({ hour: '2-digit', minute: '2-digit' })
  /** `Sen, 5 Jan 2026, 08.30–10.00 WIB`; the end's day too when it is another one. */
  const range = (from: string, to: string) => day(from) === day(to) ? `${day(from)}, ${time(from)}–${time(to)} ${name}` : `${day(from)}, ${time(from)} – ${day(to)}, ${time(to)} ${name}`
  /** For date and time fields: an instant as `2026-01-05` and `08:30` on the institution's clock, and back. */
  const local = (iso: string | number) => { const text = new Date(new Date(iso).getTime() + offset * 3600_000).toISOString(); return { date: text.slice(0, 10), time: text.slice(11, 16) } }
  const instant = (date: string, clock: string) => { const ms = Date.parse(`${date}T${clock}:00Z`) - offset * 3600_000; return Number.isFinite(ms) ? new Date(ms).toISOString() : null }
  return { day, time, range, date: format({ day: 'numeric', month: 'long', year: 'numeric' }), zone: name, local, instant }
}
export { KINDS }
