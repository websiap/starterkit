// Shapes shared by the admin page and the server, and the input parsers. Pure: no React, Hono, or database imports.
import { OBLIGATORY, parseIsoDate, type Obligatory } from './lib/prayer'
import type { MonthStart } from './lib/hijri'
import type { Look } from './lib/look'
import type { ScheduleRow } from './lib/schedule-csv'
import { canonicalMime, MEDIA_NAME_MAX, MEDIA_TYPES, type MediaKind } from './lib/media'
import { OFFICER_PRAYERS, type BookSummary, type DailyOfficer, type FridayOfficers, type Kajian, type Quote, type ScreenInfo } from './lib/info'
import { OFFICER_NAME_MAX } from './lib/officers-csv'
import { AUDIO_ITEMS_MAX, AUDIO_MODES, AUDIO_NAME_MAX, AUDIO_OFFSET_MAX, type AdzanAudio, type AudioMode, type AudioSchedule, type ScreenAudio } from './lib/audio'
import { SLIDE_TYPES, youtubeId, type ScreenSlide, type SlideSchedule, type SlideType } from './lib/slides'
import { QURBAN_KINDS, QURBAN_LABEL_MAX, RAMADHAN_NIGHTS, TAKJIL_MAX, type QurbanAnimal, type QurbanKind, type RamadhanNames, type RamadhanNight } from './lib/seasonal'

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
  look: Look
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
  /** Officers, cash books, kajian, and quotes, for their slides and the running-text shortcodes. */
  info: ScreenInfo
  /** Adzan files and playlists (phase 7). Missing in snapshots stored by older builds. */
  audio: ScreenAudio
  /** This TV's own template and palette. Missing in snapshots stored by older builds. */
  look?: Look
}
/** `durationS`: an audio or video file's length, measured in the admin's browser at upload; null when unknown. */
export type ManifestItem = { id: string; kind: MediaKind; mime: string; size: number; durationS: number | null }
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

export type Media = { id: string; kind: MediaKind; name: string; mime: string; size: number; ready: boolean; createdAt: string; slides: number; durationS: number | null }
export type MediaList = { media: Media[]; usedBytes: number; budgetBytes: number }
export type SlideRow = ScreenSlide & { enabled: boolean; mediaName: string | null }
export type SlideInput = Omit<ScreenSlide, 'id'> & { enabled: boolean }

export const DURATION_MAX_S = 6 * 3600

/** `{ name, mime, size, durationS? }` to start an upload: a known type, within its size limit. The duration (audio and video
 * only) is what the admin's browser read from the file; anything else is dropped. */
export function parseMediaStart(body: unknown): { name: string; mime: string; size: number; kind: MediaKind; durationS: number | null } | string {
  if (!body || typeof body !== 'object') return 'Permintaan tidak valid.'
  const { name, size, durationS } = body as Record<string, unknown>
  const raw = (body as Record<string, unknown>).mime
  const mime = typeof raw === 'string' ? canonicalMime(raw, typeof name === 'string' ? name : '') : ''
  const type = MEDIA_TYPES[mime]
  if (!type) return `Jenis file tidak didukung. Pakai ${Object.values(MEDIA_TYPES).map(t => t.label).join(', ')}.`
  const clean = typeof name === 'string' ? name.trim().slice(0, MEDIA_NAME_MAX) : ''
  if (!clean) return 'Nama file kosong.'
  if (typeof size !== 'number' || !Number.isSafeInteger(size) || size < 1) return 'Ukuran file tidak valid.'
  if (size > type.max) return `File ${type.label} paling besar ${Math.round(type.max / 1024 / 1024)} MB.`
  const length = type.kind !== 'image' && typeof durationS === 'number' && Number.isFinite(durationS) && durationS > 0 && durationS <= DURATION_MAX_S ? Math.round(durationS * 1000) / 1000 : null
  return { name: clean, mime, size, kind: type.kind, durationS: length }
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
  const ref = Number.isInteger(b.ref) && (b.ref as number) > 0 ? b.ref as number : null
  if (type === 'finance' && !ref) return 'Pilih buku kas.'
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
    type, mediaId: type === 'image' || type === 'video' ? mediaId : null, ref: type === 'finance' || type === 'ramadhan' ? ref : null, title, body: bodyText, url: type === 'youtube' || type === 'web' ? url : '',
    durationS: duration as number | null, exclusive: b.exclusive === true, fullscreen: b.fullscreen === true, enabled: b.enabled !== false, schedule,
  }
}

// Mosque information (phase 6).

export type Officers = { daily: DailyOfficer[]; friday: FridayOfficers[] }
export type OfficerImport = { imported: number } | { errors: string[] }
export type Books = { books: BookSummary[] }
export type BookInput = { name: string; opening: number }
export type LineInput = { date: string; kind: 'in' | 'out'; amount: number; note: string }
export type KajianInput = Omit<Kajian, 'id'>
export type QuoteInput = Omit<Quote, 'id'>
export const BOOK_NAME_MAX = 60
export const LINE_NOTE_MAX = 120
export const AMOUNT_MAX = 1_000_000_000_000
export const QUOTE_TEXT_MAX = 400
export const QUOTE_SOURCE_MAX = 100

const name = (value: unknown) => typeof value === 'string' && value.trim().length <= OFFICER_NAME_MAX ? value.trim() : null

/** The whole weekly grid from the Petugas page; empty names are allowed (that slot has no officer). */
export function parseDailyOfficers(body: unknown): DailyOfficer[] | null {
  const rows = record(body)?.daily
  if (!Array.isArray(rows) || rows.length > 35) return null
  const out: DailyOfficer[] = []
  for (const row of rows) {
    const r = record(row)
    const imam = name(r?.imam), muadzin = name(r?.muadzin)
    if (!r || !Number.isInteger(r.weekday) || (r.weekday as number) < 0 || (r.weekday as number) > 6 || !OFFICER_PRAYERS.includes(r.prayer as never) || imam === null || muadzin === null) return null
    if (out.some(o => o.weekday === r.weekday && o.prayer === r.prayer)) return null
    out.push({ weekday: r.weekday as number, prayer: r.prayer as DailyOfficer['prayer'], imam, muadzin })
  }
  return out
}

export function parseFriday(body: unknown): FridayOfficers | string {
  const r = record(body)
  if (!r || !isoDay(r.date)) return 'Tanggal tidak valid.'
  const [y, m, d] = (r.date as string).split('-').map(Number)
  if (new Date(Date.UTC(y, m - 1, d)).getUTCDay() !== 5) return 'Tanggal harus hari Jumat.'
  const khatib = name(r.khatib), imam = name(r.imam), muadzin = name(r.muadzin)
  if (khatib === null || imam === null || muadzin === null) return `Nama paling panjang ${OFFICER_NAME_MAX} karakter.`
  if (!khatib && !imam && !muadzin) return 'Isi minimal satu nama.'
  return { date: r.date as string, khatib, imam, muadzin }
}

export function parseOfficerImport(body: unknown): { kind: 'daily' | 'friday'; csv: string } | null {
  const r = record(body)
  if (!r || (r.kind !== 'daily' && r.kind !== 'friday') || typeof r.csv !== 'string' || r.csv.length > SCHEDULE_CSV_MAX) return null
  return { kind: r.kind, csv: r.csv }
}

const amount = (value: unknown, min: number) => Number.isInteger(value) && (value as number) >= min && (value as number) <= AMOUNT_MAX

export function parseBook(body: unknown): BookInput | string {
  const r = record(body)
  const bookName = typeof r?.name === 'string' ? r.name.trim() : ''
  if (!bookName || bookName.length > BOOK_NAME_MAX) return `Isi nama buku (paling panjang ${BOOK_NAME_MAX} karakter).`
  if (!amount(r!.opening, -AMOUNT_MAX)) return 'Saldo awal harus angka rupiah bulat.'
  return { name: bookName, opening: r!.opening as number }
}

export function parseLine(body: unknown): LineInput | string {
  const r = record(body)
  if (!r || !isoDay(r.date)) return 'Tanggal tidak valid.'
  if (r.kind !== 'in' && r.kind !== 'out') return 'Pilih pemasukan atau pengeluaran.'
  if (!amount(r.amount, 1)) return 'Jumlah harus angka rupiah bulat, lebih dari 0.'
  const note = typeof r.note === 'string' ? r.note.trim() : ''
  if (!note || note.length > LINE_NOTE_MAX) return `Isi keterangan (paling panjang ${LINE_NOTE_MAX} karakter).`
  return { date: r.date as string, kind: r.kind, amount: r.amount as number, note }
}

export function parseKajian(body: unknown): KajianInput | string {
  const r = record(body)
  if (!r) return 'Permintaan tidak valid.'
  const title = text(r.title, 80), speaker = text(r.speaker, 60), place = text(r.place, 60)
  if (!title || title.length > 80) return 'Isi judul kajian (paling panjang 80 karakter).'
  if (speaker.length > 60 || place.length > 60) return 'Nama pemateri dan tempat paling panjang 60 karakter.'
  if (!isoDay(r.date)) return 'Tanggal tidak valid.'
  const time = typeof r.time === 'string' ? r.time.trim() : ''
  if (time && !hhmm(time)) return 'Jam tidak valid (JJ:MM).'
  const mediaId = typeof r.mediaId === 'string' && /^[a-f0-9]{24}$/.test(r.mediaId) ? r.mediaId : null
  return { title, speaker, date: r.date as string, time, place, mediaId }
}

export function parseQuote(body: unknown): QuoteInput | string {
  const r = record(body)
  const quote = text(r?.text, QUOTE_TEXT_MAX), source = text(r?.source, QUOTE_SOURCE_MAX)
  if (!quote || quote.length > QUOTE_TEXT_MAX) return `Isi kutipan (paling panjang ${QUOTE_TEXT_MAX} karakter).`
  if (source.length > QUOTE_SOURCE_MAX) return `Sumber paling panjang ${QUOTE_SOURCE_MAX} karakter.`
  return { text: quote, source, enabled: r!.enabled !== false }
}

// Audio (phase 7).

export type AudioScheduleInput = Omit<AudioSchedule, 'id'> & { enabled: boolean }
/** A playlist as the Audio page lists it: its files' names and the total length (null if a duration is unknown). */
export type AudioScheduleRow = AudioSchedule & { enabled: boolean; itemNames: string[]; totalS: number | null }
export type AudioSettings = { schedules: AudioScheduleRow[]; adzan: AdzanAudio }

const MEDIA_ID = /^[a-f0-9]{24}$/
const intIn = (value: unknown, min: number, max: number) => Number.isInteger(value) && (value as number) >= min && (value as number) <= max

/** A playlist from the Audio page, or an Indonesian message saying what is wrong. Files are checked by the server. */
export function parseAudioSchedule(body: unknown): AudioScheduleInput | string {
  const input = record(body)
  if (!input) return 'Permintaan tidak valid.'
  const name = typeof input.name === 'string' ? input.name.trim().replace(/\s+/g, ' ') : ''
  if (!name || name.length > AUDIO_NAME_MAX) return `Nama 1–${AUDIO_NAME_MAX} karakter.`
  const mode = input.mode as AudioMode
  if (!(typeof mode === 'string' && mode in AUDIO_MODES)) return 'Pilih kapan audio diputar.'
  const prayers = Array.isArray(input.prayers) ? input.prayers : null
  if (!prayers || !prayers.every(p => OBLIGATORY.includes(p as Obligatory))) return 'Pilihan sholat tidak valid.'
  const cleanPrayers = OBLIGATORY.filter(p => prayers.includes(p))
  if (mode !== 'fixed' && !cleanPrayers.length) return 'Pilih minimal satu sholat.'
  if (mode === 'fixed' && !intIn(input.atMin, 0, 1439)) return 'Isi jam mulai.'
  if (!intIn(input.offsetMin ?? 0, 0, AUDIO_OFFSET_MAX)) return `Selisih waktu 0–${AUDIO_OFFSET_MAX} menit.`
  const days = Array.isArray(input.days) ? input.days : null
  if (!days || !days.every(d => intIn(d, 0, 6))) return 'Pilihan hari tidak valid.'
  const items = Array.isArray(input.items) ? input.items : null
  if (!items || !items.length) return 'Tambahkan minimal satu file audio.'
  if (items.length > AUDIO_ITEMS_MAX) return `Paling banyak ${AUDIO_ITEMS_MAX} file dalam satu jadwal.`
  if (!items.every(id => typeof id === 'string' && MEDIA_ID.test(id))) return 'Daftar file tidak valid.'
  if (typeof input.catchUp !== 'boolean' || typeof input.enabled !== 'boolean') return 'Permintaan tidak valid.'
  return {
    name, mode, prayers: mode === 'fixed' ? [] : cleanPrayers, atMin: mode === 'fixed' ? input.atMin as number : null, offsetMin: mode === 'fixed' ? 0 : (input.offsetMin ?? 0) as number,
    days: [...new Set(days as number[])].sort(), items: items as string[], catchUp: input.catchUp, enabled: input.enabled,
  }
}

/** `{ subuh, other }`: a media id or null for each. */
export function parseAdzan(body: unknown): AdzanAudio | null {
  const input = record(body)
  const ok = (value: unknown) => value === null || (typeof value === 'string' && MEDIA_ID.test(value))
  return input && ok(input.subuh) && ok(input.other) ? { subuh: input.subuh as string | null, other: input.other as string | null } : null
}

// Ramadhan and qurban (phase 8).

export type Ramadhan = { nights: RamadhanNight[] }
export type QurbanList = { animals: QurbanAnimal[] }
export type QurbanInput = Omit<QurbanAnimal, 'id'>

const names = (r: Record<string, unknown> | null) => {
  const imam = name(r?.imam), bilal = name(r?.bilal), kultum = name(r?.kultum)
  const takjil = typeof r?.takjil === 'string' && r.takjil.trim().length <= TAKJIL_MAX ? r.takjil.trim() : null
  return imam === null || bilal === null || kultum === null || takjil === null ? null : { imam, bilal, kultum, takjil }
}

/** `{ nights: [{ night, imam, bilal, kultum, takjil }] }`: the names of the Ramadhan table (dates are set by the generator). */
export function parseRamadhanNames(body: unknown): RamadhanNames[] | string {
  const rows = record(body)?.nights
  if (!Array.isArray(rows) || rows.length > RAMADHAN_NIGHTS) return 'Permintaan tidak valid.'
  const out: RamadhanNames[] = []
  for (const row of rows) {
    const r = record(row)
    const clean = names(r)
    if (!r || !intIn(r.night, 1, RAMADHAN_NIGHTS) || out.some(o => o.night === r.night)) return 'Permintaan tidak valid.'
    if (!clean) return `Nama paling panjang ${OFFICER_NAME_MAX} karakter, takjil ${TAKJIL_MAX}.`
    out.push({ night: r.night as number, ...clean })
  }
  return out
}

/** `{ start }`: the evening of the first tarawih (the day before 1 Ramadhan). */
export function parseRamadhanStart(body: unknown): string | null {
  const start = record(body)?.start
  return isoDay(start) ? start as string : null
}

/** An animal from the Qurban tab: its kind, a label, and one share per seat (an empty name is an open seat). */
export function parseQurban(body: unknown): QurbanInput | string {
  const r = record(body)
  if (!r || !(typeof r.kind === 'string' && r.kind in QURBAN_KINDS)) return 'Pilih jenis hewan.'
  const kind = r.kind as QurbanKind
  const label = typeof r.label === 'string' ? r.label.trim().replace(/\s+/g, ' ') : ''
  if (!label || label.length > QURBAN_LABEL_MAX) return `Isi nama hewan (paling panjang ${QURBAN_LABEL_MAX} karakter), misalnya "Sapi 1".`
  const shares = Array.isArray(r.shares) ? r.shares : []
  const seats = QURBAN_KINDS[kind].seats
  if (shares.length > seats) return `${QURBAN_KINDS[kind].short} paling banyak ${seats} peserta.`
  const out = []
  for (const share of shares) {
    const s = record(share)
    const shareName = name(s?.name)
    if (shareName === null) return `Nama peserta paling panjang ${OFFICER_NAME_MAX} karakter.`
    out.push({ name: shareName, paid: shareName !== '' && s!.paid === true })
  }
  while (out.length < seats) out.push({ name: '', paid: false })
  return { kind, label, shares: out }
}
