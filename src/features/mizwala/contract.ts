// Shapes shared by the admin page and the server, and the input parsers. Pure: no React, Hono, or database imports.
import { parseIsoDate } from './lib/prayer'
import type { MonthStart } from './lib/hijri'
import type { ScheduleRow } from './lib/schedule-csv'
import { MEDIA_NAME_MAX, MEDIA_TYPES, type MediaKind } from './lib/media'
import { SLIDE_TYPES, youtubeId, type ScreenSlide, type SlideSchedule, type SlideType } from './lib/slides'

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
export type Snapshot = {
  settings: Record<string, unknown>
  monthStarts: MonthStart[]
  agenda: { date: string; name: string }[]
  schedule: ScheduleRow[]
  ticker: { label: string; text: string }[]
  slides: ScreenSlide[]
  /** Every file the shown slides use: the TV downloads all of them before it switches to this snapshot. */
  media: ManifestItem[]
}
export type ManifestItem = { id: string; kind: MediaKind; mime: string; size: number }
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

// Media and slides (phase 5).

export type Media = { id: string; kind: MediaKind; name: string; mime: string; size: number; ready: boolean; createdAt: string; slides: number }
export type MediaList = { media: Media[]; usedBytes: number; budgetBytes: number }
export type SlideRow = ScreenSlide & { enabled: boolean; mediaName: string | null }
export type SlideInput = Omit<ScreenSlide, 'id'> & { enabled: boolean }

/** `{ name, mime, size }` to start an upload: a known type, within its size limit. */
export function parseMediaStart(body: unknown): { name: string; mime: string; size: number; kind: MediaKind } | string {
  if (!body || typeof body !== 'object') return 'Permintaan tidak valid.'
  const { name, mime, size } = body as Record<string, unknown>
  const type = typeof mime === 'string' ? MEDIA_TYPES[mime] : undefined
  if (!type) return `Jenis file tidak didukung. Pakai ${Object.values(MEDIA_TYPES).map(t => t.label).join(', ')}.`
  const clean = typeof name === 'string' ? name.trim().slice(0, MEDIA_NAME_MAX) : ''
  if (!clean) return 'Nama file kosong.'
  if (typeof size !== 'number' || !Number.isSafeInteger(size) || size < 1) return 'Ukuran file tidak valid.'
  if (size > type.max) return `File ${type.label} paling besar ${Math.round(type.max / 1024 / 1024)} MB.`
  return { name: clean, mime: mime as string, size, kind: type.kind }
}

/** `{ parts: [{ part, etag }] }` to finish an upload. */
export function parseParts(body: unknown): { part: number; etag: string }[] | null {
  const parts = (body as { parts?: unknown } | null)?.parts
  if (!Array.isArray(parts) || parts.length < 1 || parts.length > 1000) return null
  const clean = parts.map(item => item as { part?: unknown; etag?: unknown })
  return clean.every(item => Number.isSafeInteger(item.part) && typeof item.etag === 'string' && item.etag.length <= 200)
    ? clean.map(item => ({ part: item.part as number, etag: item.etag as string }))
    : null
}

const isoDay = (value: unknown) => typeof value === 'string' && parseIsoDate(value) !== null
const hhmm = (value: unknown) => typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value)
const text = (value: unknown, max: number) => typeof value === 'string' ? value.trim().slice(0, max + 1) : ''

/** A slide from the Slide form, or the Indonesian reason it is refused. Media kinds are checked by the server. */
export function parseSlide(body: unknown): SlideInput | string {
  if (!body || typeof body !== 'object') return 'Permintaan tidak valid.'
  const b = body as Record<string, unknown>
  const type = b.type as SlideType
  if (!(typeof type === 'string' && type in SLIDE_TYPES)) return 'Pilih jenis slide.'
  const title = text(b.title, 80), bodyText = text(b.body, 500), url = text(b.url, 500)
  if (title.length > 80) return 'Judul paling panjang 80 karakter.'
  if (bodyText.length > 500) return 'Isi paling panjang 500 karakter.'
  const mediaId = typeof b.mediaId === 'string' && /^[a-f0-9]{24}$/.test(b.mediaId) ? b.mediaId : null
  if ((type === 'image' || type === 'video') && !mediaId) return type === 'image' ? 'Pilih gambar.' : 'Pilih video.'
  if (type === 'text' && !title && !bodyText) return 'Isi judul atau isi pengumuman.'
  if (type === 'youtube' && !youtubeId(url)) return 'Tautan YouTube tidak dikenali.'
  if (type === 'web' && !/^https:\/\/[^\s]+$/.test(url)) return 'Alamat web harus diawali https://.'
  const duration = b.durationS
  if (!(duration === null && type === 'video') && !(Number.isInteger(duration) && (duration as number) >= 5 && (duration as number) <= 600)) return 'Durasi 5–600 detik.'
  const s = (b.schedule ?? {}) as Record<string, unknown>
  const days = Array.isArray(s.days) ? s.days : []
  if (!days.every(day => Number.isInteger(day) && day >= 0 && day <= 6)) return 'Hari tidak valid.'
  if ((s.from != null && !isoDay(s.from)) || (s.until != null && !isoDay(s.until))) return 'Tanggal jadwal tidak valid.'
  if (s.from && s.until && (s.from as string) > (s.until as string)) return 'Tanggal mulai harus sebelum tanggal selesai.'
  if ((s.start != null || s.end != null) && !(hhmm(s.start) && hhmm(s.end) && s.start !== s.end)) return 'Isi jam mulai dan jam selesai (JJ:MM), keduanya berbeda.'
  const schedule: SlideSchedule = { from: (s.from as string) ?? null, until: (s.until as string) ?? null, days: [...new Set(days as number[])].sort(), start: (s.start as string) ?? null, end: (s.end as string) ?? null }
  return {
    type, mediaId: type === 'image' || type === 'video' ? mediaId : null, title, body: bodyText, url: type === 'youtube' || type === 'web' ? url : '',
    durationS: duration as number | null, exclusive: b.exclusive === true, fullscreen: b.fullscreen === true, enabled: b.enabled !== false, schedule,
  }
}
