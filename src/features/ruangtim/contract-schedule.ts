// Types and input parsing for schedules and automation (phase 3): events (Jadwal), check-ins (Pertanyaan), and
// recurring cards (Ulangi). Shared by routes, server files, and the browser. Pure.
import { positiveId, sendId, type Failure } from './contract'
import { idList, type CheerSummary, type FileInfo } from './contract-tasks'
import { COPY_OPTIONS, dayValue, timeOfDay, type CardRule, type EventRepeat, type Weekday } from './recurrence'
import { parseRich, type RichDoc, type RichText } from './richtext'

export const SCHEDULE_LIMITS = {
  eventTitle: 200,
  eventNotes: 50_000,
  location: 500,
  /** An event lasts at most this long (an all-day event over a fortnight is fine; a year is a typo). */
  eventDays: 62,
  repeatCount: 500,
  question: 300,
  answer: 20_000,
  roundsPage: 10,
  /** The widest range of one calendar request. */
  rangeDays: 120,
} as const

/** Reminder choices of an event: none, or minutes before the start (SPEC "Jadwal"). */
export const REMINDER_MINUTES = [10, 30, 60, 1440] as const
export const REMINDER_LABELS: Record<number, string> = { 10: '10 menit sebelumnya', 30: '30 menit sebelumnya', 60: '1 jam sebelumnya', 1440: '1 hari sebelumnya' }

const DAY = 86_400_000
const bad = (error: string): Failure => ({ error, status: 400 })

function textOf(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null
  const text = value.trim().replace(/\s+/g, ' ')
  return text && text.length <= max ? text : null
}

const timeValue = (value: unknown): number | null =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value < 32_503_680_000_000 ? value : null

function weekdays(value: unknown): Weekday[] | null {
  if (!Array.isArray(value) || value.length > 7) return null
  if (!value.every(day => Number.isInteger(day) && day >= 0 && day <= 6)) return null
  return [...new Set(value as Weekday[])].sort()
}

// ---- Events ----

export type EventInput = {
  clientId?: string
  roomId: number
  title: string
  startsAt: number
  endsAt: number
  allDay: boolean
  repeat: EventRepeat
  /** null: everyone in the room. */
  participantIds: number[] | null
  reminderMinutes: number | null
  notes: RichText
  /** A meeting link or a place. */
  location: string
  secret: boolean
}

function repeatOf(value: unknown): EventRepeat | null {
  if (value === undefined || value === null) return { freq: 'none' }
  if (typeof value !== 'object') return null
  const repeat = value as Record<string, unknown>
  if (repeat.freq === 'none') return { freq: 'none' }
  if (repeat.freq !== 'daily' && repeat.freq !== 'weekly' && repeat.freq !== 'monthly') return null
  const until = repeat.until === undefined || repeat.until === null ? null : dayValue(repeat.until)
  if (until === null && repeat.until !== undefined && repeat.until !== null) return null
  const count = repeat.count === undefined || repeat.count === null ? null
    : Number.isInteger(repeat.count) && (repeat.count as number) >= 1 && (repeat.count as number) <= SCHEDULE_LIMITS.repeatCount ? repeat.count as number : undefined
  if (count === undefined) return null
  if (repeat.freq !== 'weekly') return { freq: repeat.freq, until, count }
  const days = repeat.days === undefined ? [] : weekdays(repeat.days)
  if (!days) return null
  return { freq: 'weekly', days, until, count }
}

function reminderOf(value: unknown): number | null | undefined {
  if (value === undefined || value === null) return null
  return REMINDER_MINUTES.includes(value as 10) ? value as number : undefined
}

function timing(startsAt: unknown, endsAt: unknown): { startsAt: number; endsAt: number } | Failure {
  const start = timeValue(startsAt)
  const end = endsAt === undefined || endsAt === null ? start : timeValue(endsAt)
  if (!start || !end) return bad('Waktu acara tidak valid.')
  if (end < start) return bad('Waktu selesai harus setelah waktu mulai.')
  if (end - start > SCHEDULE_LIMITS.eventDays * DAY) return bad(`Satu acara paling lama ${SCHEDULE_LIMITS.eventDays} hari.`)
  return { startsAt: start, endsAt: end }
}

export function eventInput(body: Record<string, unknown>): EventInput | Failure {
  const roomId = positiveId(body.roomId)
  if (!roomId) return bad('Pilih ruang.')
  const title = textOf(body.title, SCHEDULE_LIMITS.eventTitle)
  if (!title) return bad(`Judul wajib diisi, paling banyak ${SCHEDULE_LIMITS.eventTitle} karakter.`)
  const times = timing(body.startsAt, body.endsAt)
  if ('error' in times) return times
  const repeat = repeatOf(body.repeat)
  if (!repeat) return bad('Pengulangan tidak valid.')
  const participantIds = body.participantIds === undefined || body.participantIds === null ? null : idList(body.participantIds, 500)
  if (body.participantIds !== undefined && body.participantIds !== null && !participantIds) return bad('Peserta tidak valid.')
  const reminderMinutes = reminderOf(body.reminderMinutes)
  if (reminderMinutes === undefined) return bad('Pengingat tidak valid.')
  const notes = parseRich(body.notes ?? null, SCHEDULE_LIMITS.eventNotes)
  if (!notes) return bad('Catatan tidak valid.')
  const location = body.location === undefined || body.location === null || body.location === '' ? '' : textOf(body.location, SCHEDULE_LIMITS.location)
  if (location === null) return bad(`Tempat atau tautan paling banyak ${SCHEDULE_LIMITS.location} karakter.`)
  const clientId = sendId(body.clientId)
  if (typeof clientId === 'object') return clientId
  return { roomId, title, ...times, allDay: body.allDay === true, repeat, participantIds, reminderMinutes, notes, location, secret: body.secret === true, clientId }
}

export type EventChange = {
  title?: string
  startsAt?: number
  endsAt?: number
  allDay?: boolean
  repeat?: EventRepeat
  participantIds?: number[]
  reminderMinutes?: number | null
  notes?: RichText
  location?: string
  secret?: boolean
  archived?: boolean
  /** Cancel or bring back one occurrence (its start). */
  cancel?: { at: number; cancelled: boolean }
}

export function eventChange(body: Record<string, unknown>): EventChange | Failure {
  const change: EventChange = {}
  if (body.title !== undefined) {
    const title = textOf(body.title, SCHEDULE_LIMITS.eventTitle)
    if (!title) return bad(`Judul wajib diisi, paling banyak ${SCHEDULE_LIMITS.eventTitle} karakter.`)
    change.title = title
  }
  if (body.startsAt !== undefined || body.endsAt !== undefined) {
    if (body.startsAt === undefined || body.endsAt === undefined) return bad('Kirim waktu mulai dan selesai bersama.')
    const times = timing(body.startsAt, body.endsAt)
    if ('error' in times) return times
    Object.assign(change, times)
  }
  if (body.allDay !== undefined) {
    if (typeof body.allDay !== 'boolean') return bad('Perubahan tidak valid.')
    change.allDay = body.allDay
  }
  if (body.repeat !== undefined) {
    const repeat = repeatOf(body.repeat)
    if (!repeat) return bad('Pengulangan tidak valid.')
    change.repeat = repeat
  }
  if (body.participantIds !== undefined) {
    const ids = idList(body.participantIds, 500)
    if (!ids?.length) return bad('Pilih paling sedikit satu peserta.')
    change.participantIds = ids
  }
  if (body.reminderMinutes !== undefined) {
    const minutes = reminderOf(body.reminderMinutes)
    if (minutes === undefined) return bad('Pengingat tidak valid.')
    change.reminderMinutes = minutes
  }
  if (body.notes !== undefined) {
    const notes = parseRich(body.notes, SCHEDULE_LIMITS.eventNotes)
    if (!notes) return bad('Catatan tidak valid.')
    change.notes = notes
  }
  if (body.location !== undefined) {
    const location = body.location === null || body.location === '' ? '' : textOf(body.location, SCHEDULE_LIMITS.location)
    if (location === null) return bad(`Tempat atau tautan paling banyak ${SCHEDULE_LIMITS.location} karakter.`)
    change.location = location
  }
  for (const key of ['secret', 'archived'] as const) {
    if (body[key] === undefined) continue
    if (typeof body[key] !== 'boolean') return bad('Perubahan tidak valid.')
    change[key] = body[key] as boolean
  }
  if (body.cancel !== undefined) {
    const cancel = body.cancel as Record<string, unknown> | null
    const at = timeValue(cancel?.at)
    if (!at || typeof cancel?.cancelled !== 'boolean') return bad('Kejadian tidak valid.')
    change.cancel = { at, cancelled: cancel.cancelled }
  }
  if (!Object.keys(change).length) return bad('Tidak ada perubahan.')
  return change
}

/** One occurrence of an event, as calendars and agendas show it. */
export type EventOccurrence = {
  eventId: number
  roomId: number
  roomName: string
  title: string
  start: number
  end: number
  allDay: boolean
  repeating: boolean
  secret: boolean
  location: string
  /** I am one of its participants. */
  mine: boolean
}

export type EventDetail = {
  id: number
  roomId: number
  roomName: string
  title: string
  startsAt: number
  endsAt: number
  allDay: boolean
  repeat: EventRepeat
  reminderMinutes: number | null
  notes: RichDoc | null
  location: string
  secret: boolean
  archived: boolean
  author: { id: number; fullName: string } | null
  participants: { id: number; fullName: string }[]
  /** The occurrence asked for (`?at=`), or the next one (or the last one of an event that is over). */
  occurrence: { start: number; end: number; cancelled: boolean } | null
  /** The next occurrences, for switching between them. */
  upcoming: { start: number; end: number }[]
  /** Starts of cancelled occurrences. */
  cancelled: number[]
  files: FileInfo[]
  allowed: { edit: boolean; comment: boolean }
}

/** `?from=&to=` of a calendar request: at most `rangeDays` apart. */
export function rangeOf(from: unknown, to: unknown): { from: number; to: number } | Failure {
  const start = timeValue(Number(from))
  const end = timeValue(Number(to))
  if (!start || !end || end <= start) return bad('Rentang tanggal tidak valid.')
  if (end - start > SCHEDULE_LIMITS.rangeDays * DAY) return bad(`Rentang paling lama ${SCHEDULE_LIMITS.rangeDays} hari.`)
  return { from: start, to: end }
}

/** A comment's occurrence (`?at=` of an event's comments): a start time, or null. */
export const occurrenceParam = (value: string | undefined) => value ? timeValue(Number(value)) : null

// ---- Check-ins ----

export type CheckinInput = {
  clientId?: string
  roomId: number
  question: string
  days: Weekday[]
  time: string
  /** null: everyone in the room. */
  recipientIds: number[] | null
  secret: boolean
}

export function checkinInput(body: Record<string, unknown>): CheckinInput | Failure {
  const roomId = positiveId(body.roomId)
  if (!roomId) return bad('Pilih ruang.')
  const question = textOf(body.question, SCHEDULE_LIMITS.question)
  if (!question) return bad(`Pertanyaan wajib diisi, paling banyak ${SCHEDULE_LIMITS.question} karakter.`)
  const days = weekdays(body.days)
  if (!days?.length) return bad('Pilih paling sedikit satu hari.')
  const time = timeOfDay(body.time)
  if (!time) return bad('Jam tidak valid.')
  const recipientIds = body.recipientIds === undefined || body.recipientIds === null ? null : idList(body.recipientIds, 500)
  if (body.recipientIds !== undefined && body.recipientIds !== null && !recipientIds?.length) return bad('Pilih paling sedikit satu penerima.')
  const clientId = sendId(body.clientId)
  if (typeof clientId === 'object') return clientId
  return { roomId, question, days, time, recipientIds, secret: body.secret === true, clientId }
}

export type CheckinChange = { question?: string; days?: Weekday[]; time?: string; recipientIds?: number[]; secret?: boolean; paused?: boolean; archived?: boolean }

export function checkinChange(body: Record<string, unknown>): CheckinChange | Failure {
  const change: CheckinChange = {}
  if (body.question !== undefined) {
    const question = textOf(body.question, SCHEDULE_LIMITS.question)
    if (!question) return bad(`Pertanyaan wajib diisi, paling banyak ${SCHEDULE_LIMITS.question} karakter.`)
    change.question = question
  }
  if (body.days !== undefined) {
    const days = weekdays(body.days)
    if (!days?.length) return bad('Pilih paling sedikit satu hari.')
    change.days = days
  }
  if (body.time !== undefined) {
    const time = timeOfDay(body.time)
    if (!time) return bad('Jam tidak valid.')
    change.time = time
  }
  if (body.recipientIds !== undefined) {
    const ids = idList(body.recipientIds, 500)
    if (!ids?.length) return bad('Pilih paling sedikit satu penerima.')
    change.recipientIds = ids
  }
  for (const key of ['secret', 'paused', 'archived'] as const) {
    if (body[key] === undefined) continue
    if (typeof body[key] !== 'boolean') return bad('Perubahan tidak valid.')
    change[key] = body[key] as boolean
  }
  if (!Object.keys(change).length) return bad('Tidak ada perubahan.')
  return change
}

export function answerInput(body: Record<string, unknown>): RichText | Failure {
  const rich = parseRich(body.body, SCHEDULE_LIMITS.answer)
  if (!rich?.doc || !rich.text.trim()) return bad('Jawaban wajib diisi.')
  return rich
}

export type CheckinSummary = {
  id: number
  roomId: number
  question: string
  days: Weekday[]
  time: string
  paused: boolean
  archived: boolean
  secret: boolean
  recipients: number
  nextRoundAt: number | null
  /** The latest round: when, how many answered. */
  lastRound: { id: number; opensAt: number; answered: number } | null
  /** I am a recipient and have not answered the latest round. */
  pending: boolean
}

export type CheckinAnswer = {
  id: number
  roundId: number
  author: { id: number; fullName: string } | null
  body: RichDoc | null
  createdAt: number
  editedAt: number | null
  cheers: CheerSummary[]
  files: FileInfo[]
  comments: number
  mine: boolean
}

export type CheckinRound = {
  id: number
  opensAt: number
  answers: CheckinAnswer[]
  /** Recipients who have not answered. */
  missing: { id: number; fullName: string }[]
}

export type CheckinDetail = CheckinSummary & {
  author: { id: number; fullName: string } | null
  recipientList: { id: number; fullName: string }[]
  rounds: CheckinRound[]
  /** Older rounds exist (`?before=<round id>`). */
  hasMore: boolean
  allowed: { edit: boolean; answer: boolean; comment: boolean }
}

// ---- Recurring cards (Ulangi) ----

export type RecurrenceInput = { listId: number; rule: CardRule }

export function recurrenceInput(body: Record<string, unknown>): RecurrenceInput | Failure {
  const listId = positiveId(body.listId)
  if (!listId) return bad('Pilih list tujuan.')
  const rule = body.rule as Record<string, unknown> | undefined
  if (!rule || typeof rule !== 'object') return bad('Aturan pengulangan tidak valid.')
  const frequency = rule.frequency
  if (frequency !== 'daily' && frequency !== 'weekly' && frequency !== 'monthly') return bad('Frekuensi tidak valid.')
  const days = frequency === 'weekly' ? weekdays(rule.days) : []
  if (!days || (frequency === 'weekly' && !days.length)) return bad('Pilih paling sedikit satu hari.')
  const dayOfMonth = frequency === 'monthly' ? rule.dayOfMonth : 1
  if (!Number.isInteger(dayOfMonth) || (dayOfMonth as number) < 1 || (dayOfMonth as number) > 31) return bad('Tanggal tidak valid.')
  const time = timeOfDay(rule.time)
  if (!time) return bad('Jam tidak valid.')
  const start = dayValue(rule.start)
  if (!start) return bad('Tanggal mulai tidak valid.')
  const end = rule.end === undefined || rule.end === null || rule.end === '' ? null : dayValue(rule.end)
  if (end === null && rule.end !== undefined && rule.end !== null && rule.end !== '') return bad('Tanggal akhir tidak valid.')
  if (end && end < start) return bad('Tanggal akhir harus setelah tanggal mulai.')
  const suffix = rule.suffix ?? 'none'
  if (suffix !== 'none' && suffix !== 'date' && suffix !== 'week' && suffix !== 'sequence') return bad('Akhiran nama tidak valid.')
  const copyBody = (rule.copy ?? {}) as Record<string, unknown>
  const copy = Object.fromEntries(COPY_OPTIONS.map(option => [option, copyBody[option] === true])) as CardRule['copy']
  return { listId, rule: { frequency, days, dayOfMonth: dayOfMonth as number, time, start, end, suffix, copy } }
}

export type RecurrenceInfo = {
  listId: number
  listName: string
  rule: CardRule
  nextRunAt: number | null
  lastRunAt: number | null
  /** Cards made so far. */
  sequence: number
}
