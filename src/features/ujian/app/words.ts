import { usePublicSettings } from '@/ui/site'
import { KINDS, wordsOf, zoneOf, type Words } from '../kinds'

/** The words for a participant, group, subject, and teacher at this institution (SPEC 4). */
export const useWords = (): Words => wordsOf(usePublicSettings()['ujian.kind'])
/** Dates and times on the institution's clock, whatever the device is set to: `Sen, 5 Jan 2026` and `08.30`. */
export function useClock() {
  const name = usePublicSettings()['ujian.timezone'] ?? 'WIB', { zone: timeZone } = zoneOf(name)
  const format = (options: Intl.DateTimeFormatOptions) => (iso: string | number) => new Intl.DateTimeFormat('id-ID', { timeZone, ...options }).format(new Date(iso))
  const day = format({ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }), time = format({ hour: '2-digit', minute: '2-digit' })
  /** `Sen, 5 Jan 2026, 08.30–10.00 WIB`; the end's day too when it is another one. */
  const range = (from: string, to: string) => day(from) === day(to) ? `${day(from)}, ${time(from)}–${time(to)} ${name}` : `${day(from)}, ${time(from)} – ${day(to)}, ${time(to)} ${name}`
  return { day, time, range, zone: name }
}
export { KINDS }
