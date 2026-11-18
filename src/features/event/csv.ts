// CSV files for the organizer's exports. Pure. A byte order mark lets spreadsheet apps read UTF-8; a cell that starts
// like a formula is prefixed with ' so it opens as text.
import { fromUtc, type Timezone } from './recurrence'

export type Cell = string | number | null

const cell = (value: Cell) => {
  if (value === null) return ''
  let text = String(value)
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export const toCsv = (rows: Cell[][]) => '﻿' + rows.map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n'

/** "2030-05-01 19:00" in the event's time zone, or empty. */
export const localTime = (instant: string | null, timezone: Timezone) => { if (!instant) return ''; const { day, time } = fromUtc(instant, timezone); return `${day} ${time}` }
