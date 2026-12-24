import { usePublicSettings } from '@/ui/site'
import { clockText, dayOf, DEFAULT_TIMEZONE, momentText, rangeText, zoneShort } from '@/features/armada/time'

/** The office's zone and texts in it. Every screen shows these, never the device's zone (SPEC 4). */
export function useOffice() {
  const zone = usePublicSettings()['armada.timezone'] ?? DEFAULT_TIMEZONE
  return {
    zone, short: zoneShort(zone),
    clock: (iso: string) => clockText(Date.parse(iso), zone),
    moment: (iso: string) => momentText(Date.parse(iso), zone),
    range: (start: string, end: string) => rangeText(Date.parse(start), Date.parse(end), zone),
    /** An early finish beside its plan: `10.24 (rencana 12.00)`, with the days when they differ. */
    ended: (at: string, planned: string) => {
      const [a, b] = [Date.parse(at), Date.parse(planned)]
      const text = dayOf(a, zone) === dayOf(b, zone) ? clockText : momentText
      return `${text(a, zone)} (rencana ${text(b, zone)})`
    },
  }
}
