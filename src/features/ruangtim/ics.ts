// The private calendar feed (SPEC "Langganan kalender"): an iCalendar (RFC 5545) document for Google or Apple Calendar.
// Occurrences are written one by one (no RRULE), in UTC; all-day events as dates in the company's time zone. Pure.
import { addDays, dayKey } from './app/format'

export type IcsEvent = {
  uid: string
  start: number
  end: number
  allDay: boolean
  title: string
  description: string
  location: string
  url: string
  /** Last change, for clients that cache. */
  updatedAt: number
}

const utc = (at: number) => new Date(at).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
const date = (key: string) => key.replace(/-/g, '')

/** Escapes a TEXT value (RFC 5545 3.3.11). */
export const icsText = (value: string) => value.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')

/** Folds a content line at 75 octets (RFC 5545 3.1), never inside a UTF-8 character. */
export function foldLine(line: string): string {
  const encoder = new TextEncoder()
  if (encoder.encode(line).length <= 75) return line
  const parts: string[] = []
  let current = ''
  let size = 0
  for (const char of line) {
    const bytes = encoder.encode(char).length
    const limit = parts.length ? 74 : 75 // continuation lines start with a space
    if (size + bytes > limit) {
      parts.push(current)
      current = ''
      size = 0
    }
    current += char
    size += bytes
  }
  parts.push(current)
  return parts.join('\r\n ')
}

export function icsCalendar(name: string, events: IcsEvent[], timeZone: string, now = Date.now()): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Ruang Tim//Jadwal//ID',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${icsText(name)}`,
    `X-WR-TIMEZONE:${timeZone}`,
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
  ]
  for (const event of events) {
    lines.push('BEGIN:VEVENT', `UID:${event.uid}`, `DTSTAMP:${utc(now)}`, `LAST-MODIFIED:${utc(event.updatedAt)}`)
    if (event.allDay) {
      const first = dayKey(event.start, timeZone)
      // DTEND is exclusive: the day after the last day.
      const last = dayKey(Math.max(event.start, event.end - 1), timeZone)
      lines.push(`DTSTART;VALUE=DATE:${date(first)}`, `DTEND;VALUE=DATE:${date(addDays(last, 1))}`)
    } else {
      lines.push(`DTSTART:${utc(event.start)}`, `DTEND:${utc(Math.max(event.end, event.start))}`)
    }
    lines.push(`SUMMARY:${icsText(event.title)}`)
    if (event.description) lines.push(`DESCRIPTION:${icsText(event.description)}`)
    if (event.location) lines.push(`LOCATION:${icsText(event.location)}`)
    lines.push(`URL:${event.url}`, 'END:VEVENT')
  }
  lines.push('END:VCALENDAR')
  return lines.map(foldLine).join('\r\n') + '\r\n'
}
