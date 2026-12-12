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

/** A paired TV as the Layar page lists it. `upToDate`: its last report names the current snapshot version. */
export type Screen = {
  id: number
  name: string
  createdAt: string
  lastSeenAt: string | null
  revoked: boolean
  upToDate: boolean
  storageFree: number | null
  appVersion: string | null
}
/** What the TV learns from `GET /api/tv/state`. A revoked or unknown screen is `new`. */
export type ScreenState = { status: 'new' } | { status: 'pending'; code: string; expiresAt: string } | { status: 'paired'; name: string }
/** The whole content a TV shows, as `GET /api/tv/snapshot` returns it. Its version is the SHA-256 of this JSON. */
export type Snapshot = { settings: Record<string, unknown>; monthStarts: MonthStart[]; agenda: { date: string; name: string }[]; schedule: ScheduleRow[]; ticker: { label: string; text: string }[] }
/** What the TV reports with each snapshot request (headers), so Layar shows whether it is current. */
export type ScreenReport = { applied: string | null; storageFree: number | null; appVersion: string | null }

export const SCREEN_NAME_MAX = 60

/** A screen name: trimmed, 1–60 characters, or null. */
export function screenName(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const name = value.trim().replace(/\s+/g, ' ')
  return name.length >= 1 && name.length <= SCREEN_NAME_MAX ? name : null
}

/** `{ code, name }` from the Layar form: the six digits the TV shows (spaces ignored) and a name. */
export function parseApprove(body: unknown): { code: string; name: string } | null {
  if (!body || typeof body !== 'object') return null
  const { code, name } = body as Record<string, unknown>
  const digits = typeof code === 'string' ? code.replace(/\s/g, '') : ''
  const clean = screenName(name)
  return /^\d{6}$/.test(digits) && clean ? { code: digits, name: clean } : null
}

export type TickerRow = { id: number; label: string; text: string; enabled: boolean }
export const TICKER_LABEL_MAX = 40
export const TICKER_TEXT_MAX = 300

/** `{ label, text, enabled? }` for a running text row: label may be empty, text 1–300 characters. */
export function parseTickerRow(body: unknown): { label: string; text: string; enabled: boolean } | null {
  if (!body || typeof body !== 'object') return null
  const { label = '', text, enabled = true } = body as Record<string, unknown>
  if (typeof label !== 'string' || typeof text !== 'string' || typeof enabled !== 'boolean') return null
  const cleanLabel = label.trim(), cleanText = text.trim().replace(/\s+/g, ' ')
  return cleanLabel.length <= TICKER_LABEL_MAX && cleanText.length >= 1 && cleanText.length <= TICKER_TEXT_MAX ? { label: cleanLabel, text: cleanText, enabled } : null
}
