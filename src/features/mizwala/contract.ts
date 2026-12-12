// Shapes shared by the admin page and the server, and the input parsers. Pure: no React, Hono, or database imports.
import { parseIsoDate } from './lib/prayer'
import type { MonthStart } from './lib/hijri'
import type { ScheduleRow } from './lib/schedule-csv'

export type AgendaItem = { id: number; date: string; name: string }
export type Calendar = { monthStarts: MonthStart[]; agenda: AgendaItem[] }
export type Schedule = { rows: ScheduleRow[] }
export type ScheduleImport = { imported: number } | { errors: string[] }

export const AGENDA_NAME_MAX = 80
export const SCHEDULE_CSV_MAX = 200_000

const record = (body: unknown): Record<string, unknown> | null => (body && typeof body === 'object' && !Array.isArray(body) ? body as Record<string, unknown> : null)

/** `{ year, month, start }`; `start: null` removes the declared start. */
export function parseMonthStart(body: unknown): { year: number; month: number; start: string | null } | null {
  const input = record(body)
  if (!input || !Number.isInteger(input.year) || !Number.isInteger(input.month)) return null
  if (input.start === null) return { year: input.year as number, month: input.month as number, start: null }
  return typeof input.start === 'string' && parseIsoDate(input.start) ? { year: input.year as number, month: input.month as number, start: input.start } : null
}

export function parseAgenda(body: unknown): { date: string; name: string } | null {
  const input = record(body)
  const name = typeof input?.name === 'string' ? input.name.trim() : ''
  if (!input || typeof input.date !== 'string' || !parseIsoDate(input.date) || !name || name.length > AGENDA_NAME_MAX) return null
  return { date: input.date, name }
}

export function parseScheduleImport(body: unknown): string | null {
  const csv = record(body)?.csv
  return typeof csv === 'string' && csv.length <= SCHEDULE_CSV_MAX ? csv : null
}
