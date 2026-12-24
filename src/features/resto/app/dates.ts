import { localDate } from '../time'

// Report days are the outlet's local days, so "today" comes from the outlet's timezone, not from the device's clock
// settings. Without a timezone (not loaded yet) the device's is used.

export const today = (timeZone?: string, now = new Date()) => localDate(now, timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone)

const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)

export function presetRanges(day: string) {
  const yesterday = addDays(day, -1)
  return [
    { label: 'Hari ini', from: day, to: day },
    { label: 'Kemarin', from: yesterday, to: yesterday },
    { label: '7 hari', from: addDays(day, -6), to: day },
    { label: 'Bulan ini', from: `${day.slice(0, 8)}01`, to: day },
  ]
}
