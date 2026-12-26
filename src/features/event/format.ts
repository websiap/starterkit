// Dates and money as the organizer and buyers read them, in the event's time zone. Pure: used by server-rendered
// pages and both React bundles.
import type { EntryPrices } from './availability'
import { fromUtc, TIMEZONES, type Timezone } from './recurrence'

const formats = new Map<string, Intl.DateTimeFormat>()
function format(timezone: Timezone, options: Intl.DateTimeFormatOptions) {
  const key = timezone + JSON.stringify(options)
  if (!formats.has(key)) formats.set(key, new Intl.DateTimeFormat('id-ID', { timeZone: timezone, ...options }))
  return formats.get(key)!
}

/** "Sel, 10 Mar 2030" */
export const formatDay = (instant: string, timezone: Timezone) => format(timezone, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(instant))
/** "Sab, 21 Nov", for lists already grouped by month. */
export const formatShortDay = (instant: string, timezone: Timezone) => format(timezone, { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(instant))
/** "09.00" */
export const formatTime = (instant: string, timezone: Timezone) => format(timezone, { hour: '2-digit', minute: '2-digit' }).format(new Date(instant))
/** "Sel, 10 Mar 2030 · 09.00–12.00 WIB" (the end's day too when it differs). */
export function formatRange(start: string, end: string | null, timezone: Timezone) {
  const zone = TIMEZONES[timezone].label
  if (!end) return `${formatDay(start, timezone)} · ${formatTime(start, timezone)} ${zone}`
  const sameDay = fromUtc(start, timezone).day === fromUtc(end, timezone).day
  return sameDay
    ? `${formatDay(start, timezone)} · ${formatTime(start, timezone)}–${formatTime(end, timezone)} ${zone}`
    : `${formatDay(start, timezone)} ${formatTime(start, timezone)} – ${formatDay(end, timezone)} ${formatTime(end, timezone)} ${zone}`
}
/** "Maret 2030", for grouping dates by month. */
export const formatMonth = (instant: string, timezone: Timezone) => format(timezone, { month: 'long', year: 'numeric' }).format(new Date(instant))

/** A UTC instant as the value of `<input type="datetime-local">` in the time zone. */
export const toLocalInput = (instant: string, timezone: Timezone) => { const { day, time } = fromUtc(instant, timezone); return `${day}T${time}` }

const relative = new Intl.RelativeTimeFormat('id-ID', { numeric: 'auto' })
/** "3 hari lagi", "besok", "2 jam lalu". */
export function fromNow(instant: string, now = Date.now()) {
  const seconds = (Date.parse(instant) - now) / 1000
  const units: [Intl.RelativeTimeFormatUnit, number][] = [['day', 86_400], ['hour', 3_600], ['minute', 60]]
  for (const [unit, size] of units) if (Math.abs(seconds) >= size) return relative.format(Math.round(seconds / size), unit)
  return relative.format(Math.round(seconds), 'second')
}

const rupiahFormat = new Intl.NumberFormat('id-ID')
/** "Rp50.000" */
export const rupiah = (value: number) => `Rp${rupiahFormat.format(value)}`

/** What getting in costs, on the organizer page: "Gratis", "Ada tiket gratis", "Donasi mulai Rp10.000", "Mulai Rp125.000". */
export function entryLabel({ free, donation, paid }: EntryPrices): string {
  if (free) return paid === null ? 'Gratis' : 'Ada tiket gratis'
  if (donation === 0) return 'Donasi bebas'
  if (paid === null) return `Donasi mulai ${rupiah(donation!)}`
  return `Mulai ${rupiah(donation === null ? paid : Math.min(donation, paid))}`
}
